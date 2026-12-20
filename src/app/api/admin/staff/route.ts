import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { generateOpaqueToken } from "@/lib/codes/crockford";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { hashPassword } from "@/server/auth/password";
import { getClientIpHash, revokeAllUserSessions } from "@/server/auth/session";
import { getDb, isPgUniqueViolation } from "@/server/db";
import { tables, usersCashier } from "@/server/db/schema";
import { writeAuditLog } from "@/server/services/audit";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const db = getDb();

    const cashiers = await db
      .select({
        id: usersCashier.id,
        name: usersCashier.name,
        username: usersCashier.username,
        isActive: usersCashier.isActive,
        lastLoginAt: usersCashier.lastLoginAt,
        createdAt: usersCashier.createdAt,
      })
      .from(usersCashier)
      .where(eq(usersCashier.businessId, session.businessId))
      .orderBy(asc(usersCashier.createdAt));

    const tableRows = await db
      .select()
      .from(tables)
      .where(eq(tables.businessId, session.businessId))
      .orderBy(asc(tables.createdAt));

    return NextResponse.json({ cashiers, tables: tableRows });
  } catch (err) {
    return authErrorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const ipHash = getClientIpHash(req);
    const db = getDb();
    const body = (await req.json()) as Record<string, unknown>;
    const action = body.action as string;

    if (action === "create_cashier") {
      const parsed = z
        .object({
          name: z.string().trim().min(2).max(60),
          username: z.string().trim().toLowerCase().regex(/^[a-z0-9_.-]{3,30}$/),
          password: z.string().min(10, "Cashier password must be at least 10 characters"),
        })
        .safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid cashier details" },
          { status: 400 }
        );
      }

      try {
        const [created] = await db
          .insert(usersCashier)
          .values({
            businessId: session.businessId,
            name: parsed.data.name,
            username: parsed.data.username,
            passwordHash: await hashPassword(parsed.data.password),
            isActive: true,
          })
          .returning({
            id: usersCashier.id,
            name: usersCashier.name,
            username: usersCashier.username,
            isActive: usersCashier.isActive,
          });

        await writeAuditLog(db, {
          businessId: session.businessId,
          actorId: session.userId,
          role: "admin",
          action: "staff.cashier_created",
          entityType: "users_cashier",
          entityId: created?.id,
          ipHash,
        });
        return NextResponse.json({ ok: true, cashier: created }, { status: 201 });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          return NextResponse.json({ error: "Username already exists" }, { status: 409 });
        }
        throw err;
      }
    }

    if (action === "toggle_cashier") {
      const parsed = z
        .object({ id: z.string().uuid(), isActive: z.boolean() })
        .safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

      await db
        .update(usersCashier)
        .set({ isActive: parsed.data.isActive, updatedAt: new Date() })
        .where(
          and(
            eq(usersCashier.id, parsed.data.id),
            eq(usersCashier.businessId, session.businessId)
          )
        );
      if (!parsed.data.isActive) {
        await revokeAllUserSessions("cashier", parsed.data.id);
      }
      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: session.userId,
        role: "admin",
        action: parsed.data.isActive ? "staff.cashier_enabled" : "staff.cashier_disabled",
        entityType: "users_cashier",
        entityId: parsed.data.id,
        ipHash,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "reset_cashier_password") {
      const parsed = z
        .object({ id: z.string().uuid(), newPassword: z.string().min(10) })
        .safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: "New password must be at least 10 characters" },
          { status: 400 }
        );
      }
      await db
        .update(usersCashier)
        .set({
          passwordHash: await hashPassword(parsed.data.newPassword),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(usersCashier.id, parsed.data.id),
            eq(usersCashier.businessId, session.businessId)
          )
        );
      await revokeAllUserSessions("cashier", parsed.data.id);
      return NextResponse.json({ ok: true });
    }

    if (action === "create_table") {
      const parsed = z.object({ label: z.string().trim().min(1).max(40) }).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Label required" }, { status: 400 });

      const [created] = await db
        .insert(tables)
        .values({
          businessId: session.businessId,
          label: parsed.data.label,
          token: generateOpaqueToken(16),
          isActive: true,
        })
        .returning();

      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: session.userId,
        role: "admin",
        action: "table.created",
        entityType: "table",
        entityId: created?.id,
        after: { label: parsed.data.label },
        ipHash,
      });
      return NextResponse.json({ ok: true, table: created }, { status: 201 });
    }

    if (action === "revoke_table") {
      const parsed = z.object({ id: z.string().uuid() }).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
      await db
        .update(tables)
        .set({ isActive: false, updatedAt: new Date() })
        .where(
          and(eq(tables.id, parsed.data.id), eq(tables.businessId, session.businessId))
        );
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return authErrorResponse(err);
  }
}
