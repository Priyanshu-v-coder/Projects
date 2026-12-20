import { NextResponse } from "next/server";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { adminRewardItemSchema } from "@/lib/validation/schemas";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getClientIpHash } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { rewardItems } from "@/server/db/schema";
import { writeAuditLog } from "@/server/services/audit";

const MAX_ACTIVE_REWARDS = 10;

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const db = getDb();
    const items = await db
      .select()
      .from(rewardItems)
      .where(
        and(
          eq(rewardItems.businessId, session.businessId),
          isNull(rewardItems.deletedAt)
        )
      )
      .orderBy(asc(rewardItems.sortOrder), asc(rewardItems.createdAt));

    const activeCount = items.filter((i) => i.isActive).length;
    return NextResponse.json({
      items,
      activeCount,
      maxActive: MAX_ACTIVE_REWARDS,
    });
  } catch (err) {
    return authErrorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const parsed = adminRewardItemSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid reward item" },
        { status: 400 }
      );
    }

    const db = getDb();
    if (parsed.data.isActive) {
      const existingActive = await db
        .select({ id: rewardItems.id })
        .from(rewardItems)
        .where(
          and(
            eq(rewardItems.businessId, session.businessId),
            eq(rewardItems.isActive, true),
            isNull(rewardItems.deletedAt)
          )
        );
      if (existingActive.length >= MAX_ACTIVE_REWARDS) {
        return NextResponse.json(
          {
            error: `Maximum ${MAX_ACTIVE_REWARDS} active reward items allowed. Hide or archive one first.`,
          },
          { status: 409 }
        );
      }
    }

    const [created] = await db
      .insert(rewardItems)
      .values({
        businessId: session.businessId,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        imageUrl: parsed.data.imageUrl ?? null,
        sortOrder: parsed.data.sortOrder,
        isActive: parsed.data.isActive,
      })
      .returning();

    await writeAuditLog(db, {
      businessId: session.businessId,
      actorId: session.userId,
      role: "admin",
      action: "reward.created",
      entityType: "reward_item",
      entityId: created?.id,
      after: created,
      ipHash: getClientIpHash(req),
    });

    return NextResponse.json({ ok: true, item: created }, { status: 201 });
  } catch (err) {
    return authErrorResponse(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const parsed = adminRewardItemSchema
      .partial()
      .extend({ id: z.string().uuid() })
      .safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
    }

    const db = getDb();
    const [existing] = await db
      .select()
      .from(rewardItems)
      .where(
        and(
          eq(rewardItems.id, parsed.data.id),
          eq(rewardItems.businessId, session.businessId),
          isNull(rewardItems.deletedAt)
        )
      )
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "Reward item not found" }, { status: 404 });
    }

    if (parsed.data.isActive === true && !existing.isActive) {
      const existingActive = await db
        .select({ id: rewardItems.id })
        .from(rewardItems)
        .where(
          and(
            eq(rewardItems.businessId, session.businessId),
            eq(rewardItems.isActive, true),
            isNull(rewardItems.deletedAt)
          )
        );
      if (existingActive.length >= MAX_ACTIVE_REWARDS) {
        return NextResponse.json(
          { error: `Maximum ${MAX_ACTIVE_REWARDS} active reward items allowed.` },
          { status: 409 }
        );
      }
    }

    const [updated] = await db
      .update(rewardItems)
      .set({
        name: parsed.data.name ?? existing.name,
        description:
          parsed.data.description !== undefined
            ? parsed.data.description
            : existing.description,
        imageUrl:
          parsed.data.imageUrl !== undefined ? parsed.data.imageUrl : existing.imageUrl,
        sortOrder: parsed.data.sortOrder ?? existing.sortOrder,
        isActive: parsed.data.isActive ?? existing.isActive,
        updatedAt: new Date(),
      })
      .where(eq(rewardItems.id, existing.id))
      .returning();

    await writeAuditLog(db, {
      businessId: session.businessId,
      actorId: session.userId,
      role: "admin",
      action: "reward.updated",
      entityType: "reward_item",
      entityId: existing.id,
      before: existing,
      after: updated,
      ipHash: getClientIpHash(req),
    });

    return NextResponse.json({ ok: true, item: updated });
  } catch (err) {
    return authErrorResponse(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const body = z.object({ id: z.string().uuid() }).safeParse(await req.json());
    if (!body.success) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });

    const db = getDb();
    // Soft-delete so historical redemption snapshots remain intact
    await db
      .update(rewardItems)
      .set({ isActive: false, deletedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(rewardItems.id, body.data.id),
          eq(rewardItems.businessId, session.businessId)
        )
      );

    await writeAuditLog(db, {
      businessId: session.businessId,
      actorId: session.userId,
      role: "admin",
      action: "reward.archived",
      entityType: "reward_item",
      entityId: body.data.id,
      ipHash: getClientIpHash(req),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return authErrorResponse(err);
  }
}
