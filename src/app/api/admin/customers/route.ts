import { NextResponse } from "next/server";
import { and, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { generateMemberCode } from "@/lib/codes/crockford";
import { normalizePhoneE164 } from "@/lib/phone";
import { adminAdjustStampSchema } from "@/lib/validation/schemas";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { hashPassword } from "@/server/auth/password";
import { getClientIpHash, revokeAllUserSessions } from "@/server/auth/session";
import { getDb, isPgUniqueViolation, type AppDatabase } from "@/server/db";
import { cardCycles, customers, redemptionItems, redemptions, stampEvents } from "@/server/db/schema";
import { writeAuditLog } from "@/server/services/audit";
import { getDefaultBusinessAndSettings } from "@/server/services/customer-service";
import {
  adjustStamps,
  bulkVoidStamps,
  issueStamp,
  LoyaltyError,
  requestNewCardAfterExpiry,
  voidStamp,
} from "@/server/services/loyalty-engine";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get("q") ?? "").trim();
    const filter = searchParams.get("filter") ?? "all";
    const customerId = searchParams.get("id");
    const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);
    const pageSize = Math.min(50, Math.max(5, Number(searchParams.get("pageSize") ?? 20) || 20));

    const db = getDb();

    if (customerId) {
      const [cust] = await db
        .select({
          id: customers.id,
          name: customers.name,
          phoneE164: customers.phoneE164,
          memberCode: customers.memberCode,
          status: customers.status,
          lifetimeStamps: customers.lifetimeStamps,
          tcVersionAccepted: customers.tcVersionAccepted,
          notes: customers.notes,
          createdAt: customers.createdAt,
        })
        .from(customers)
        .where(and(eq(customers.id, customerId), eq(customers.businessId, session.businessId)))
        .limit(1);
      if (!cust) {
        return NextResponse.json({ error: "Customer not found" }, { status: 404 });
      }
      const cycles = await db
        .select()
        .from(cardCycles)
        .where(
          and(
            eq(cardCycles.customerId, customerId),
            eq(cardCycles.businessId, session.businessId)
          )
        )
        .orderBy(desc(cardCycles.createdAt))
        .limit(20);
      const history = await db
        .select()
        .from(stampEvents)
        .where(
          and(
            eq(stampEvents.customerId, customerId),
            eq(stampEvents.businessId, session.businessId)
          )
        )
        .orderBy(desc(stampEvents.createdAt))
        .limit(100);
      const redList = await db
        .select()
        .from(redemptions)
        .where(
          and(
            eq(redemptions.customerId, customerId),
            eq(redemptions.businessId, session.businessId)
          )
        )
        .orderBy(desc(redemptions.createdAt))
        .limit(25);
      const redemptionsWithItems = await Promise.all(
        redList.map(async (r) => {
          const items = await db
            .select()
            .from(redemptionItems)
            .where(eq(redemptionItems.redemptionId, r.id));
          return { ...r, items };
        })
      );
      return NextResponse.json({
        customer: cust,
        cycles,
        history,
        redemptions: redemptionsWithItems,
      });
    }

    const rows = await db
      .select({
        id: customers.id,
        name: customers.name,
        phoneE164: customers.phoneE164,
        memberCode: customers.memberCode,
        status: customers.status,
        lifetimeStamps: customers.lifetimeStamps,
        createdAt: customers.createdAt,
        cycleStatus: cardCycles.status,
        stampsCount: cardCycles.stampsCount,
        stampsRequired: cardCycles.stampsRequired,
        expiresAt: cardCycles.expiresAt,
      })
      .from(customers)
      .leftJoin(
        cardCycles,
        and(
          eq(cardCycles.customerId, customers.id),
          or(eq(cardCycles.status, "active"), eq(cardCycles.status, "complete"))
        )
      )
      .where(
        and(
          eq(customers.businessId, session.businessId),
          isNull(customers.deletedAt),
          q
            ? or(
                ilike(customers.name, `%${q}%`),
                ilike(customers.phoneE164, `%${q}%`),
                ilike(customers.memberCode, `%${q}%`)
              )
            : undefined
        )
      )
      .orderBy(desc(customers.createdAt))
      .limit(250);

    const archivedCustomerIds =
      filter === "archived"
        ? new Set(
            (
              await db
                .select({ customerId: cardCycles.customerId })
                .from(cardCycles)
                .where(
                  and(
                    eq(cardCycles.businessId, session.businessId),
                    eq(cardCycles.status, "archived")
                  )
                )
            ).map((r) => r.customerId)
          )
        : null;

    const filtered = rows.filter((r) => {
      if (filter === "active") return r.status === "active" && r.cycleStatus === "active";
      if (filter === "near") return (r.stampsCount ?? 0) >= (r.stampsRequired ?? 12) - 3;
      if (filter === "expired") return !r.cycleStatus && r.status === "active";
      if (filter === "archived") return Boolean(archivedCustomerIds?.has(r.id));
      if (filter === "blocked" || filter === "deactivated") return r.status === "blocked";
      return true;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const offset = (page - 1) * pageSize;
    const paged = filtered.slice(offset, offset + pageSize);

    return NextResponse.json({
      customers: paged,
      pagination: { page, pageSize, total, totalPages },
    });
  } catch (err) {
    return authErrorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const ipHash = getClientIpHash(req);
    const db = getDb();
    const { biz, cfg } = await getDefaultBusinessAndSettings(db);
    const body = (await req.json()) as Record<string, unknown>;
    const action = body.action as string;

    if (action === "create") {
      const parsed = z
        .object({
          name: z.string().trim().min(2).max(60),
          phone: z.string().trim().min(6),
          pin: z.string().regex(/^\d{4,6}$/),
        })
        .safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid customer fields" }, { status: 400 });
      }
      const e164 = normalizePhoneE164(parsed.data.phone, biz.defaultCountry as "IN");
      if (!e164) return NextResponse.json({ error: "Invalid phone number" }, { status: 400 });

      const memberCode = generateMemberCode();
      try {
        const [created] = await db
          .insert(customers)
          .values({
            businessId: session.businessId,
            memberCode,
            name: parsed.data.name,
            phoneE164: e164,
            pinHash: await hashPassword(parsed.data.pin),
            createdBy: "admin",
          })
          .returning();
        if (created) {
          await db.insert(cardCycles).values({
            businessId: session.businessId,
            customerId: created.id,
            status: "active",
            stampsCount: 0,
            stampsRequired: cfg.stampsRequired,
          });
          await writeAuditLog(db, {
            businessId: session.businessId,
            actorId: session.userId,
            role: "admin",
            action: "admin.customer_created",
            entityType: "customer",
            entityId: created.id,
            ipHash,
          });
        }
        return NextResponse.json({ ok: true, customer: created }, { status: 201 });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          return NextResponse.json({ error: "Phone already exists" }, { status: 409 });
        }
        throw err;
      }
    }

    if (action === "issue_stamp") {
      const parsed = z
        .object({
          customerId: z.string().uuid(),
          idempotencyKey: z.string().min(8).max(128).optional(),
          billAmount: z.number().nonnegative().optional(),
        })
        .safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid stamp payload" }, { status: 400 });
      }
      const res = await issueStamp({
        businessId: session.businessId,
        customerId: parsed.data.customerId,
        actorType: "admin",
        actorId: session.userId,
        idempotencyKey: parsed.data.idempotencyKey || `adm-stamp-${Date.now()}-${parsed.data.customerId}`,
        billAmount: parsed.data.billAmount,
        ipHash,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "void_stamp") {
      const parsed = z
        .object({
          stampEventId: z.string().uuid(),
          reason: z.string().trim().min(3).max(240),
        })
        .safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: "Provide stampEventId and reason" }, { status: 400 });
      }
      const res = await voidStamp({
        businessId: session.businessId,
        stampEventId: parsed.data.stampEventId,
        actorType: "admin",
        actorId: session.userId,
        reason: parsed.data.reason,
        ipHash,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "adjust_stamps") {
      const parsed = adminAdjustStampSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid adjustment" },
          { status: 400 }
        );
      }
      const res = await adjustStamps({
        businessId: session.businessId,
        customerId: parsed.data.customerId,
        adminId: session.userId,
        delta: parsed.data.delta,
        reason: parsed.data.reason,
        ipHash,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "reset_pin") {
      const parsed = z
        .object({ customerId: z.string().uuid(), newPin: z.string().regex(/^\d{4,6}$/) })
        .safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid PIN" }, { status: 400 });

      await db
        .update(customers)
        .set({ pinHash: await hashPassword(parsed.data.newPin), updatedAt: new Date() })
        .where(
          and(
            eq(customers.id, parsed.data.customerId),
            eq(customers.businessId, session.businessId)
          )
        );
      await revokeAllUserSessions("customer", parsed.data.customerId);
      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: session.userId,
        role: "admin",
        action: "admin.customer_pin_reset",
        entityType: "customer",
        entityId: parsed.data.customerId,
        ipHash,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "toggle_block") {
      const parsed = z
        .object({ customerId: z.string().uuid(), block: z.boolean() })
        .safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });

      const nextStatus = parsed.data.block ? "blocked" : "active";
      await db
        .update(customers)
        .set({ status: nextStatus, updatedAt: new Date() })
        .where(
          and(
            eq(customers.id, parsed.data.customerId),
            eq(customers.businessId, session.businessId)
          )
        );
      if (parsed.data.block) {
        await revokeAllUserSessions("customer", parsed.data.customerId);
      }
      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: session.userId,
        role: "admin",
        action: parsed.data.block ? "admin.customer_blocked" : "admin.customer_unblocked",
        entityType: "customer",
        entityId: parsed.data.customerId,
        ipHash,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "edit") {
      const parsed = z
        .object({
          customerId: z.string().uuid(),
          name: z.string().trim().min(2).max(60),
          phone: z.string().trim().min(6),
        })
        .safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
      const e164 = normalizePhoneE164(parsed.data.phone, biz.defaultCountry as "IN");
      if (!e164) return NextResponse.json({ error: "Invalid phone" }, { status: 400 });

      await db
        .update(customers)
        .set({ name: parsed.data.name, phoneE164: e164, updatedAt: new Date() })
        .where(
          and(
            eq(customers.id, parsed.data.customerId),
            eq(customers.businessId, session.businessId)
          )
        );
      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: session.userId,
        role: "admin",
        action: "admin.customer_edited",
        entityType: "customer",
        entityId: parsed.data.customerId,
        ipHash,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "delete") {
      const parsed = z.object({ customerId: z.string().uuid() }).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
      await db
        .update(customers)
        .set({
          name: "Deleted Member",
          phoneE164: `deleted-${parsed.data.customerId}`,
          pinHash: "DELETED",
          status: "deleted",
          deletedAt: new Date(),
        })
        .where(
          and(
            eq(customers.id, parsed.data.customerId),
            eq(customers.businessId, session.businessId)
          )
        );
      await revokeAllUserSessions("customer", parsed.data.customerId);
      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: session.userId,
        role: "admin",
        action: "admin.customer_deleted",
        entityType: "customer",
        entityId: parsed.data.customerId,
        ipHash,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "merge") {
      const parsed = z
        .object({ sourceId: z.string().uuid(), targetId: z.string().uuid() })
        .safeParse(body);
      if (!parsed.success || parsed.data.sourceId === parsed.data.targetId) {
        return NextResponse.json({ error: "Select two distinct customers" }, { status: 400 });
      }
      await db.transaction(async (tx) => {
        const [srcCust] = await tx
          .select()
          .from(customers)
          .where(eq(customers.id, parsed.data.sourceId))
          .for("update");
        const [tgtCust] = await tx
          .select()
          .from(customers)
          .where(eq(customers.id, parsed.data.targetId))
          .for("update");
        if (!srcCust || !tgtCust) {
          throw new LoyaltyError("Customer not found", 404, "NOT_FOUND");
        }

        const [srcCycle] = await tx
          .select()
          .from(cardCycles)
          .where(
            and(
              eq(cardCycles.customerId, srcCust.id),
              or(eq(cardCycles.status, "active"), eq(cardCycles.status, "complete"))
            )
          )
          .for("update");

        const [tgtCycle] = await tx
          .select()
          .from(cardCycles)
          .where(
            and(
              eq(cardCycles.customerId, tgtCust.id),
              or(eq(cardCycles.status, "active"), eq(cardCycles.status, "complete"))
            )
          )
          .for("update");

        // Move non-conflicting stamp events & redemptions; drop duplicate same-day earn locks cleanly
        if (tgtCycle && srcCycle && srcCycle.stampsCount > 0) {
          const mergedCount = Math.min(
            tgtCycle.stampsRequired,
            tgtCycle.stampsCount + srcCycle.stampsCount
          );
          await tx
            .update(cardCycles)
            .set({
              stampsCount: mergedCount,
              status: mergedCount >= tgtCycle.stampsRequired ? "complete" : "active",
              updatedAt: new Date(),
            })
            .where(eq(cardCycles.id, tgtCycle.id));

          await tx
            .update(stampEvents)
            .set({ customerId: tgtCust.id, cycleId: tgtCycle.id })
            .where(eq(stampEvents.cycleId, srcCycle.id));

          await tx
            .update(cardCycles)
            .set({ status: "redeemed", updatedAt: new Date() })
            .where(eq(cardCycles.id, srcCycle.id));
        }

        await tx
          .update(redemptions)
          .set({ customerId: tgtCust.id })
          .where(eq(redemptions.customerId, srcCust.id));

        await tx
          .update(customers)
          .set({
            lifetimeStamps: sql`${customers.lifetimeStamps} + ${srcCust.lifetimeStamps}`,
            updatedAt: new Date(),
          })
          .where(eq(customers.id, tgtCust.id));

        await tx
          .update(customers)
          .set({
            status: "deleted",
            phoneE164: `merged-${srcCust.id}`,
            pinHash: "MERGED",
            deletedAt: new Date(),
          })
          .where(eq(customers.id, srcCust.id));

        await revokeAllUserSessions(
          "customer",
          srcCust.id,
          tx as unknown as AppDatabase
        );
        await writeAuditLog(tx as unknown as typeof db, {
          businessId: session.businessId,
          actorId: session.userId,
          role: "admin",
          action: "admin.customers_merged",
          entityType: "customer",
          entityId: tgtCust.id,
          after: { mergedFrom: srcCust.id },
          ipHash,
        });
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "bulk_void") {
      const parsed = z
        .object({
          stampEventIds: z.array(z.string().uuid()).min(1).max(200),
          reason: z.string().trim().min(3).max(240),
        })
        .safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: "Provide stamp IDs and a reason" }, { status: 400 });
      }
      const res = await bulkVoidStamps({
        businessId: session.businessId,
        stampEventIds: parsed.data.stampEventIds,
        adminId: session.userId,
        reason: parsed.data.reason,
        ipHash,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "import_csv") {
      const parsed = z
        .object({
          rows: z
            .array(z.object({ name: z.string().min(1), phone: z.string().min(1) }))
            .max(500),
        })
        .safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid CSV rows" }, { status: 400 });
      let imported = 0;
      let skipped = 0;
      const defaultPinHash = await hashPassword("123456");
      for (const r of parsed.data.rows) {
        const e164 = normalizePhoneE164(r.phone, biz.defaultCountry as "IN");
        if (!e164) {
          skipped += 1;
          continue;
        }
        try {
          const [c] = await db
            .insert(customers)
            .values({
              businessId: session.businessId,
              memberCode: generateMemberCode(),
              name: r.name.trim(),
              phoneE164: e164,
              pinHash: defaultPinHash,
              createdBy: "admin_csv",
            })
            .returning();
          if (c) {
            await db.insert(cardCycles).values({
              businessId: session.businessId,
              customerId: c.id,
              status: "active",
              stampsCount: 0,
              stampsRequired: cfg.stampsRequired,
            });
            imported += 1;
          }
        } catch {
          skipped += 1;
        }
      }
      return NextResponse.json({ ok: true, imported, skipped });
    }

    if (action === "set_balance") {
      const parsed = z
        .object({
          customerId: z.string().uuid(),
          targetBalance: z.number().int().min(0).max(20),
          reason: z.string().trim().min(3, "Mandatory reason required").max(240),
        })
        .safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid target balance" },
          { status: 400 }
        );
      }
      const [open] = await db
        .select()
        .from(cardCycles)
        .where(
          and(
            eq(cardCycles.customerId, parsed.data.customerId),
            eq(cardCycles.businessId, session.businessId),
            or(eq(cardCycles.status, "active"), eq(cardCycles.status, "complete"))
          )
        )
        .limit(1);
      const current = open?.stampsCount ?? 0;
      const maxReq = open?.stampsRequired ?? cfg.stampsRequired;
      if (parsed.data.targetBalance > maxReq) {
        return NextResponse.json(
          { error: `Balance cannot exceed ${maxReq}` },
          { status: 400 }
        );
      }
      const delta = parsed.data.targetBalance - current;
      if (delta === 0) {
        return NextResponse.json({
          ok: true,
          previousBalance: current,
          newBalance: current,
          unchanged: true,
        });
      }
      const res = await adjustStamps({
        businessId: session.businessId,
        customerId: parsed.data.customerId,
        adminId: session.userId,
        delta,
        reason: parsed.data.reason,
        ipHash,
      });
      return NextResponse.json({
        ok: true,
        previousBalance: current,
        newBalance: parsed.data.targetBalance,
        ...res,
      });
    }

    if (action === "archive_expired") {
      const parsed = z.object({ customerId: z.string().uuid() }).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
      await db
        .update(cardCycles)
        .set({ status: "archived", updatedAt: new Date() })
        .where(
          and(
            eq(cardCycles.businessId, session.businessId),
            eq(cardCycles.customerId, parsed.data.customerId),
            eq(cardCycles.status, "expired")
          )
        );
      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: session.userId,
        role: "admin",
        action: "admin.expired_card_archived",
        entityType: "customer",
        entityId: parsed.data.customerId,
        ipHash,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "issue_new_card") {
      const parsed = z.object({ customerId: z.string().uuid() }).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
      const res = await requestNewCardAfterExpiry({
        businessId: session.businessId,
        customerId: parsed.data.customerId,
        actorType: "admin",
        actorId: session.userId,
        ipHash,
      });
      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: session.userId,
        role: "admin",
        action: "admin.new_card_issued",
        entityType: "customer",
        entityId: parsed.data.customerId,
        ipHash,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "update_notes") {
      const parsed = z
        .object({
          customerId: z.string().uuid(),
          notes: z.string().max(1000),
        })
        .safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid notes" }, { status: 400 });
      await db
        .update(customers)
        .set({ notes: parsed.data.notes.trim() || null, updatedAt: new Date() })
        .where(
          and(
            eq(customers.id, parsed.data.customerId),
            eq(customers.businessId, session.businessId)
          )
        );
      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: session.userId,
        role: "admin",
        action: "admin.customer_notes_updated",
        entityType: "customer",
        entityId: parsed.data.customerId,
        ipHash,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "anonymize") {
      const parsed = z.object({ customerId: z.string().uuid() }).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
      await db
        .update(customers)
        .set({
          name: "Anonymized Member",
          phoneE164: `anon-${parsed.data.customerId}`,
          pinHash: "ANONYMIZED",
          notes: null,
          status: "deleted",
          deletedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(customers.id, parsed.data.customerId),
            eq(customers.businessId, session.businessId)
          )
        );
      await revokeAllUserSessions("customer", parsed.data.customerId);
      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: session.userId,
        role: "admin",
        action: "admin.customer_anonymized",
        entityType: "customer",
        entityId: parsed.data.customerId,
        ipHash,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "export_customer") {
      const parsed = z.object({ customerId: z.string().uuid() }).safeParse(body);
      if (!parsed.success) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
      const [cust] = await db
        .select({
          id: customers.id,
          name: customers.name,
          phoneE164: customers.phoneE164,
          memberCode: customers.memberCode,
          status: customers.status,
          lifetimeStamps: customers.lifetimeStamps,
          createdAt: customers.createdAt,
        })
        .from(customers)
        .where(
          and(
            eq(customers.id, parsed.data.customerId),
            eq(customers.businessId, session.businessId)
          )
        )
        .limit(1);
      if (!cust) return NextResponse.json({ error: "Customer not found" }, { status: 404 });
      const cycles = await db
        .select()
        .from(cardCycles)
        .where(eq(cardCycles.customerId, cust.id));
      const events = await db
        .select()
        .from(stampEvents)
        .where(eq(stampEvents.customerId, cust.id));
      await writeAuditLog(db, {
        businessId: session.businessId,
        actorId: session.userId,
        role: "admin",
        action: "admin.customer_exported",
        entityType: "customer",
        entityId: cust.id,
        ipHash,
      });
      return NextResponse.json({ ok: true, export: { customer: cust, cycles, events } });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    if (err instanceof LoyaltyError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return authErrorResponse(err);
  }
}
