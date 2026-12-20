import crypto from "crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { generateRedeemCode } from "@/lib/codes/crockford";
import { getDb, isPgUniqueViolation, type AppDatabase } from "@/server/db";
import {
  business,
  cardCycles,
  customers,
  redemptionItems,
  redemptions,
  rewardItems,
  settings,
  stampEvents,
} from "@/server/db/schema";
import { writeAuditLog } from "./audit";

export class LoyaltyError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getLocalDate(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function addCalendarMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const expectedMonth = (result.getUTCMonth() + months) % 12;
  result.setUTCMonth(result.getUTCMonth() + months);
  // Clamp month overflow (e.g. Jan 31 + 1 month -> Feb 28/29 instead of Mar 3)
  if (result.getUTCMonth() !== expectedMonth && expectedMonth >= 0) {
    result.setUTCDate(0);
  }
  return result;
}

type TxType = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

async function getBusinessAndSettingsTx(tx: TxType, businessId: string) {
  const [biz] = await tx
    .select()
    .from(business)
    .where(eq(business.id, businessId))
    .limit(1);
  const [cfg] = await tx
    .select()
    .from(settings)
    .where(eq(settings.businessId, businessId))
    .limit(1);

  if (!biz || !cfg) {
    throw new LoyaltyError("Business configuration missing", 500, "CONFIG_MISSING");
  }
  return { biz, cfg };
}

/**
 * Lazily expires an active cycle past `expiresAt` OR a complete cycle past `claimExpiresAt`.
 * Preserves all history and records an explicit `'expire'` ledger event.
 */
export async function syncCycleExpiryTx(
  tx: TxType,
  businessId: string,
  customerId: string,
  timezone: string,
  now: Date
) {
  const openCycles = await tx
    .select()
    .from(cardCycles)
    .where(
      and(
        eq(cardCycles.businessId, businessId),
        eq(cardCycles.customerId, customerId),
        inArray(cardCycles.status, ["active", "complete"])
      )
    )
    .for("update");

  const cycle = openCycles[0];
  if (!cycle) return null;

  const activeExpired =
    cycle.status === "active" && cycle.expiresAt !== null && now >= cycle.expiresAt;
  const claimExpired =
    cycle.status === "complete" &&
    cycle.claimExpiresAt !== null &&
    now >= cycle.claimExpiresAt;

  if (!activeExpired && !claimExpired) {
    return cycle;
  }

  await tx
    .update(cardCycles)
    .set({ status: "expired", updatedAt: now })
    .where(eq(cardCycles.id, cycle.id));

  // Expire any pending redemption attached to this cycle
  await tx
    .update(redemptions)
    .set({ status: "expired", updatedAt: now })
    .where(and(eq(redemptions.cycleId, cycle.id), eq(redemptions.status, "pending")));

  if (cycle.stampsCount > 0) {
    await tx.insert(stampEvents).values({
      businessId,
      customerId,
      cycleId: cycle.id,
      type: "expire",
      delta: -cycle.stampsCount,
      actorType: "system",
      reason: activeExpired
        ? "Stamps expired after cycle window"
        : "Completed card claim window expired",
      idempotencyKey: `expire-${cycle.id}`,
      localDate: getLocalDate(now, timezone),
    });
  }

  await writeAuditLog(tx as unknown as AppDatabase, {
    businessId,
    role: "system",
    action: "cycle.expired",
    entityType: "card_cycle",
    entityId: cycle.id,
    before: { status: cycle.status, stampsCount: cycle.stampsCount },
    after: { status: "expired", reason: activeExpired ? "cycle_ttl" : "claim_window_ttl" },
  });

  return null;
}

export async function issueStamp(
  params: {
    businessId: string;
    customerId: string;
    actorType: "cashier" | "admin";
    actorId: string;
    idempotencyKey: string;
    billAmount?: number;
    tableId?: string;
    now?: Date;
    ipHash?: string;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? getDb();
  const now = params.now ?? new Date();

  try {
    return await db.transaction(async (tx) => {
      // 1. Idempotency check
      const [existingEvent] = await tx
        .select()
        .from(stampEvents)
        .where(eq(stampEvents.idempotencyKey, params.idempotencyKey))
        .limit(1);

      if (existingEvent) {
        const [existingCycle] = await tx
          .select()
          .from(cardCycles)
          .where(eq(cardCycles.id, existingEvent.cycleId))
          .limit(1);
        return {
          idempotentReplay: true,
          event: existingEvent,
          cycle: existingCycle,
        };
      }

      const { biz, cfg } = await getBusinessAndSettingsTx(tx, params.businessId);
      const localDate = getLocalDate(now, biz.timezone);

      // 2. Lock customer row
      const [cust] = await tx
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.id, params.customerId),
            eq(customers.businessId, params.businessId),
            isNull(customers.deletedAt)
          )
        )
        .for("update");

      if (!cust) {
        throw new LoyaltyError("Customer not found", 404, "CUSTOMER_NOT_FOUND");
      }
      if (cust.status === "blocked") {
        throw new LoyaltyError("Customer account is blocked", 403, "CUSTOMER_BLOCKED");
      }

      // 3. Staff blocklist check (only restricts cashiers; admins can override if needed)
      if (
        params.actorType === "cashier" &&
        cfg.staffPhoneBlocklist.includes(cust.phoneE164)
      ) {
        throw new LoyaltyError(
          "This mobile number is on the staff blocklist",
          403,
          "STAFF_BLOCKLIST"
        );
      }

      // 4. Optional minimum bill amount check
      const minBill = Number(cfg.minBillAmount);
      if (minBill > 0 && (params.billAmount ?? 0) < minBill) {
        throw new LoyaltyError(
          `Minimum qualifying bill is ${biz.currency} ${minBill}`,
          400,
          "MIN_BILL_NOT_MET"
        );
      }

      // 5. Lazy cycle expiry check
      let cycle = await syncCycleExpiryTx(
        tx,
        params.businessId,
        cust.id,
        biz.timezone,
        now
      );

      if (cycle && cycle.status === "complete") {
        throw new LoyaltyError(
          "Card already has all required stamps — customer must redeem first",
          409,
          "CARD_COMPLETE"
        );
      }

      // 6. Daily limit check (non-voided earn events on localDate)
      const todayEarns = await tx
        .select({ id: stampEvents.id })
        .from(stampEvents)
        .where(
          and(
            eq(stampEvents.customerId, cust.id),
            eq(stampEvents.type, "earn"),
            eq(stampEvents.voided, false),
            eq(stampEvents.localDate, localDate)
          )
        );

      if (todayEarns.length >= cfg.maxStampsPerDay) {
        throw new LoyaltyError(
          "Daily stamp limit reached for today",
          409,
          "DAILY_LIMIT_REACHED"
        );
      }

      // 7. Cooldown check against last active earn stamp
      if (cfg.minStampGapMinutes > 0) {
        const [lastEarn] = await tx
          .select({ createdAt: stampEvents.createdAt })
          .from(stampEvents)
          .where(
            and(
              eq(stampEvents.customerId, cust.id),
              eq(stampEvents.type, "earn"),
              eq(stampEvents.voided, false)
            )
          )
          .orderBy(desc(stampEvents.createdAt))
          .limit(1);

        if (lastEarn) {
          const diffMs = now.getTime() - lastEarn.createdAt.getTime();
          const gapMs = cfg.minStampGapMinutes * 60_000;
          if (diffMs < gapMs) {
            const minsLeft = Math.ceil((gapMs - diffMs) / 60_000);
            throw new LoyaltyError(
              `Cooldown active: next stamp allowed in ${minsLeft} min`,
              409,
              "COOLDOWN_ACTIVE"
            );
          }
        }
      }

      // 8. Create fresh active cycle if none exists (after expiry or new reset)
      if (!cycle) {
        const expiresAt = addCalendarMonths(now, cfg.expiryMonths);
        const [createdCycle] = await tx
          .insert(cardCycles)
          .values({
            businessId: params.businessId,
            customerId: cust.id,
            status: "active",
            stampsCount: 0,
            stampsRequired: cfg.stampsRequired,
            startedAt: now,
            expiresAt,
          })
          .returning();
        if (!createdCycle) throw new Error("Failed to create card cycle");
        cycle = createdCycle;
      }

      const nextCount = cycle.stampsCount + 1;
      const reachedGoal = nextCount >= cycle.stampsRequired;
      const startedAt = cycle.startedAt ?? now;
      const expiresAt = cycle.expiresAt ?? addCalendarMonths(now, cfg.expiryMonths);
      const claimExpiresAt = reachedGoal
        ? new Date(now.getTime() + cfg.claimWindowDays * 86400_000)
        : null;

      const [updatedCycle] = await tx
        .update(cardCycles)
        .set({
          stampsCount: nextCount,
          status: reachedGoal ? "complete" : "active",
          startedAt,
          expiresAt,
          completedAt: reachedGoal ? now : null,
          claimExpiresAt,
          updatedAt: now,
        })
        .where(eq(cardCycles.id, cycle.id))
        .returning();

      const [event] = await tx
        .insert(stampEvents)
        .values({
          businessId: params.businessId,
          customerId: cust.id,
          cycleId: cycle.id,
          type: "earn",
          delta: 1,
          actorType: params.actorType,
          actorId: params.actorId,
          tableId: params.tableId ?? null,
          billAmount: params.billAmount !== undefined ? String(params.billAmount) : null,
          reason: "Counter purchase stamp",
          idempotencyKey: params.idempotencyKey,
          localDate,
          createdAt: now,
        })
        .returning();

      await tx
        .update(customers)
        .set({
          lifetimeStamps: sql`${customers.lifetimeStamps} + 1`,
          updatedAt: now,
        })
        .where(eq(customers.id, cust.id));

      await writeAuditLog(tx as unknown as AppDatabase, {
        businessId: params.businessId,
        actorId: params.actorId,
        role: params.actorType,
        action: "stamp.issued",
        entityType: "stamp_event",
        entityId: event?.id,
        after: {
          customerId: cust.id,
          cycleId: cycle.id,
          stampsCount: nextCount,
          completed: reachedGoal,
        },
        ipHash: params.ipHash,
      });

      return {
        idempotentReplay: false,
        event,
        cycle: updatedCycle,
      };
    });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      throw new LoyaltyError(
        "Daily stamp limit already recorded",
        409,
        "DAILY_LIMIT_REACHED"
      );
    }
    throw err;
  }
}

export async function voidStamp(
  params: {
    businessId: string;
    stampEventId: string;
    actorType: "cashier" | "admin";
    actorId: string;
    reason: string;
    now?: Date;
    ipHash?: string;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? getDb();
  const now = params.now ?? new Date();

  return db.transaction(async (tx) => {
    const { biz } = await getBusinessAndSettingsTx(tx, params.businessId);

    const [ev] = await tx
      .select()
      .from(stampEvents)
      .where(
        and(
          eq(stampEvents.id, params.stampEventId),
          eq(stampEvents.businessId, params.businessId)
        )
      )
      .for("update");

    if (!ev) {
      throw new LoyaltyError("Stamp event not found", 404, "STAMP_NOT_FOUND");
    }
    if (ev.type !== "earn") {
      throw new LoyaltyError("Only purchase stamps can be voided", 400, "INVALID_VOID_TYPE");
    }
    if (ev.voided) {
      throw new LoyaltyError("Stamp already voided", 409, "ALREADY_VOIDED");
    }

    if (params.actorType === "cashier") {
      if (ev.actorId !== params.actorId) {
        throw new LoyaltyError(
          "Cashiers can only void their own stamps",
          403,
          "FORBIDDEN_VOID"
        );
      }
      const ageMs = now.getTime() - ev.createdAt.getTime();
      if (ageMs > 10 * 60_000) {
        throw new LoyaltyError(
          "10-minute cashier void window has expired",
          403,
          "VOID_WINDOW_EXPIRED"
        );
      }
    }

    const [cycle] = await tx
      .select()
      .from(cardCycles)
      .where(eq(cardCycles.id, ev.cycleId))
      .for("update");

    if (!cycle || cycle.status === "redeemed" || cycle.status === "expired") {
      throw new LoyaltyError(
        "Cannot void a stamp from a closed or expired cycle",
        409,
        "CYCLE_CLOSED"
      );
    }

    // Cancel any pending redemption if card drops below goal
    await tx
      .update(redemptions)
      .set({ status: "cancelled", updatedAt: now })
      .where(and(eq(redemptions.cycleId, cycle.id), eq(redemptions.status, "pending")));

    const [voidEvent] = await tx
      .insert(stampEvents)
      .values({
        businessId: params.businessId,
        customerId: ev.customerId,
        cycleId: cycle.id,
        type: "void",
        delta: -1,
        actorType: params.actorType,
        actorId: params.actorId,
        reason: params.reason,
        idempotencyKey: `void-${ev.id}`,
        localDate: getLocalDate(now, biz.timezone),
        createdAt: now,
      })
      .returning();

    await tx
      .update(stampEvents)
      .set({
        voided: true,
        voidedByEventId: voidEvent?.id ?? null,
      })
      .where(eq(stampEvents.id, ev.id));

    const nextCount = Math.max(0, cycle.stampsCount - 1);
    const [updatedCycle] = await tx
      .update(cardCycles)
      .set({
        stampsCount: nextCount,
        status: "active",
        completedAt: null,
        claimExpiresAt: null,
        updatedAt: now,
      })
      .where(eq(cardCycles.id, cycle.id))
      .returning();

    await tx
      .update(customers)
      .set({
        lifetimeStamps: sql`GREATEST(0, ${customers.lifetimeStamps} - 1)`,
        updatedAt: now,
      })
      .where(eq(customers.id, ev.customerId));

    await writeAuditLog(tx as unknown as AppDatabase, {
      businessId: params.businessId,
      actorId: params.actorId,
      role: params.actorType,
      action: "stamp.voided",
      entityType: "stamp_event",
      entityId: ev.id,
      before: { stampsCount: cycle.stampsCount },
      after: { stampsCount: nextCount, reason: params.reason },
      ipHash: params.ipHash,
    });

    return { voidEvent, cycle: updatedCycle };
  });
}

/**
 * Bulk-voids fraudulent earn stamps atomically inside one transaction.
 */
export async function bulkVoidStamps(
  params: {
    businessId: string;
    stampEventIds: string[];
    adminId: string;
    reason: string;
    now?: Date;
    ipHash?: string;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? getDb();
  const now = params.now ?? new Date();
  const uniqueIds = Array.from(new Set(params.stampEventIds));
  if (uniqueIds.length === 0) {
    throw new LoyaltyError("At least one stamp event ID is required", 400, "EMPTY_IDS");
  }

  return db.transaction(async (tx) => {
    const { biz } = await getBusinessAndSettingsTx(tx, params.businessId);
    const localDate = getLocalDate(now, biz.timezone);

    const events = await tx
      .select()
      .from(stampEvents)
      .where(
        and(
          eq(stampEvents.businessId, params.businessId),
          inArray(stampEvents.id, uniqueIds)
        )
      )
      .for("update");

    let voidedCount = 0;
    for (const ev of events) {
      if (ev.type !== "earn" || ev.voided) continue;

      const [cycle] = await tx
        .select()
        .from(cardCycles)
        .where(eq(cardCycles.id, ev.cycleId))
        .for("update");

      if (!cycle || cycle.status === "redeemed" || cycle.status === "expired") {
        continue;
      }

      await tx
        .update(redemptions)
        .set({ status: "cancelled", updatedAt: now })
        .where(and(eq(redemptions.cycleId, cycle.id), eq(redemptions.status, "pending")));

      const [voidEv] = await tx
        .insert(stampEvents)
        .values({
          businessId: params.businessId,
          customerId: ev.customerId,
          cycleId: cycle.id,
          type: "void",
          delta: -1,
          actorType: "admin",
          actorId: params.adminId,
          reason: params.reason,
          idempotencyKey: `bulk-void-${ev.id}`,
          localDate,
          createdAt: now,
        })
        .returning();

      await tx
        .update(stampEvents)
        .set({ voided: true, voidedByEventId: voidEv?.id ?? null })
        .where(eq(stampEvents.id, ev.id));

      const nextCount = Math.max(0, cycle.stampsCount - 1);
      await tx
        .update(cardCycles)
        .set({
          stampsCount: nextCount,
          status: "active",
          completedAt: null,
          claimExpiresAt: null,
          updatedAt: now,
        })
        .where(eq(cardCycles.id, cycle.id));

      await tx
        .update(customers)
        .set({
          lifetimeStamps: sql`GREATEST(0, ${customers.lifetimeStamps} - 1)`,
          updatedAt: now,
        })
        .where(eq(customers.id, ev.customerId));

      voidedCount += 1;
    }

    await writeAuditLog(tx as unknown as AppDatabase, {
      businessId: params.businessId,
      actorId: params.adminId,
      role: "admin",
      action: "stamp.bulk_voided",
      entityType: "stamp_event",
      after: { requested: uniqueIds.length, voidedCount, reason: params.reason },
      ipHash: params.ipHash,
    });

    return { voidedCount };
  });
}

export async function adjustStamps(
  params: {
    businessId: string;
    customerId: string;
    adminId: string;
    delta: number;
    reason: string;
    now?: Date;
    ipHash?: string;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? getDb();
  const now = params.now ?? new Date();

  return db.transaction(async (tx) => {
    const { biz, cfg } = await getBusinessAndSettingsTx(tx, params.businessId);
    const [cust] = await tx
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.id, params.customerId),
          eq(customers.businessId, params.businessId),
          isNull(customers.deletedAt)
        )
      )
      .for("update");

    if (!cust) throw new LoyaltyError("Customer not found", 404, "CUSTOMER_NOT_FOUND");

    let cycle = await syncCycleExpiryTx(tx, params.businessId, cust.id, biz.timezone, now);
    if (!cycle) {
      const [created] = await tx
        .insert(cardCycles)
        .values({
          businessId: params.businessId,
          customerId: cust.id,
          status: "active",
          stampsCount: 0,
          stampsRequired: cfg.stampsRequired,
          startedAt: now,
          expiresAt: addCalendarMonths(now, cfg.expiryMonths),
        })
        .returning();
      if (!created) throw new Error("Failed to create cycle");
      cycle = created;
    }

    const beforeCount = cycle.stampsCount;
    const nextCount = Math.max(0, Math.min(cycle.stampsRequired, beforeCount + params.delta));
    const actualDelta = nextCount - beforeCount;
    if (actualDelta === 0) {
      throw new LoyaltyError("Adjustment yields no stamp change", 400, "NO_CHANGE");
    }

    const isComplete = nextCount >= cycle.stampsRequired;
    const [updatedCycle] = await tx
      .update(cardCycles)
      .set({
        stampsCount: nextCount,
        status: isComplete ? "complete" : "active",
        startedAt: cycle.startedAt ?? now,
        expiresAt: cycle.expiresAt ?? addCalendarMonths(now, cfg.expiryMonths),
        completedAt: isComplete ? now : null,
        claimExpiresAt: isComplete
          ? new Date(now.getTime() + cfg.claimWindowDays * 86400_000)
          : null,
        updatedAt: now,
      })
      .where(eq(cardCycles.id, cycle.id))
      .returning();

    const [event] = await tx
      .insert(stampEvents)
      .values({
        businessId: params.businessId,
        customerId: cust.id,
        cycleId: cycle.id,
        type: "adjust",
        delta: actualDelta,
        actorType: "admin",
        actorId: params.adminId,
        reason: params.reason,
        idempotencyKey: `adj-${crypto.randomUUID()}`,
        localDate: getLocalDate(now, biz.timezone),
        createdAt: now,
      })
      .returning();

    await tx
      .update(customers)
      .set({
        lifetimeStamps: sql`GREATEST(0, ${customers.lifetimeStamps} + ${actualDelta})`,
        updatedAt: now,
      })
      .where(eq(customers.id, cust.id));

    await writeAuditLog(tx as unknown as AppDatabase, {
      businessId: params.businessId,
      actorId: params.adminId,
      role: "admin",
      action: "stamp.adjusted",
      entityType: "card_cycle",
      entityId: cycle.id,
      before: { stampsCount: beforeCount },
      after: { stampsCount: nextCount, delta: actualDelta, reason: params.reason },
      ipHash: params.ipHash,
    });

    return { event, cycle: updatedCycle };
  });
}

export async function createPendingRedemption(
  params: {
    businessId: string;
    customerId: string;
    rewardItemIds: string[];
    now?: Date;
    ipHash?: string;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? getDb();
  const now = params.now ?? new Date();

  return db.transaction(async (tx) => {
    const { biz, cfg } = await getBusinessAndSettingsTx(tx, params.businessId);
    const [cust] = await tx
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.id, params.customerId),
          eq(customers.businessId, params.businessId),
          isNull(customers.deletedAt)
        )
      )
      .for("update");

    if (!cust || cust.status !== "active") {
      throw new LoyaltyError("Account unavailable for redemption", 403, "CUSTOMER_BLOCKED");
    }

    const cycle = await syncCycleExpiryTx(tx, params.businessId, cust.id, biz.timezone, now);
    if (!cycle || cycle.status !== "complete") {
      throw new LoyaltyError(
        "Complete all stamps on your card before redeeming",
        409,
        "CARD_NOT_COMPLETE"
      );
    }

    const [existingPending] = await tx
      .select()
      .from(redemptions)
      .where(and(eq(redemptions.cycleId, cycle.id), eq(redemptions.status, "pending")))
      .for("update");

    if (existingPending) {
      throw new LoyaltyError(
        "A pending redemption already exists for this cycle",
        409,
        "REDEMPTION_ALREADY_PENDING"
      );
    }

    const distinctIds = Array.from(new Set(params.rewardItemIds));
    if (
      distinctIds.length !== cfg.rewardPickCount ||
      distinctIds.length !== params.rewardItemIds.length
    ) {
      throw new LoyaltyError(
        `Please select exactly ${cfg.rewardPickCount} distinct reward items`,
        400,
        "INVALID_PICK_COUNT"
      );
    }

    const activeCatalog = await tx
      .select()
      .from(rewardItems)
      .where(
        and(
          eq(rewardItems.businessId, params.businessId),
          eq(rewardItems.isActive, true),
          isNull(rewardItems.deletedAt)
        )
      );

    if (activeCatalog.length < cfg.rewardPickCount) {
      throw new LoyaltyError(
        "Reward catalog currently has fewer active items than required; contact staff",
        409,
        "CATALOG_INSUFFICIENT"
      );
    }

    const chosenItems = distinctIds.map((id) => {
      const found = activeCatalog.find((item) => item.id === id);
      if (!found) {
        throw new LoyaltyError(
          "One or more selected reward items are no longer active",
          400,
          "REWARD_ITEM_INACTIVE"
        );
      }
      return found;
    });

    const redeemExpiresAt =
      cycle.claimExpiresAt ?? new Date(now.getTime() + cfg.claimWindowDays * 86400_000);

    const [redemption] = await tx
      .insert(redemptions)
      .values({
        businessId: params.businessId,
        customerId: cust.id,
        cycleId: cycle.id,
        status: "pending",
        redeemCode: generateRedeemCode(),
        pickCountRequired: cfg.rewardPickCount,
        expiresAt: redeemExpiresAt,
      })
      .returning();

    if (!redemption) throw new Error("Failed to create redemption");

    const insertedItems = await tx
      .insert(redemptionItems)
      .values(
        chosenItems.map((item) => ({
          businessId: params.businessId,
          redemptionId: redemption.id,
          rewardItemId: item.id,
          itemNameSnapshot: item.name,
        }))
      )
      .returning();

    await writeAuditLog(tx as unknown as AppDatabase, {
      businessId: params.businessId,
      actorId: cust.id,
      role: "customer",
      action: "redemption.created",
      entityType: "redemption",
      entityId: redemption.id,
      after: {
        redeemCode: redemption.redeemCode,
        items: insertedItems.map((i) => i.itemNameSnapshot),
      },
      ipHash: params.ipHash,
    });

    return { redemption, items: insertedItems };
  });
}

export async function cancelPendingRedemption(
  params: {
    businessId: string;
    redemptionId: string;
    actorType: "customer" | "admin";
    actorId: string;
    ipHash?: string;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? getDb();
  const now = new Date();

  return db.transaction(async (tx) => {
    const [red] = await tx
      .select()
      .from(redemptions)
      .where(
        and(
          eq(redemptions.id, params.redemptionId),
          eq(redemptions.businessId, params.businessId)
        )
      )
      .for("update");

    if (!red) throw new LoyaltyError("Redemption not found", 404, "REDEMPTION_NOT_FOUND");
    if (params.actorType === "customer" && red.customerId !== params.actorId) {
      throw new LoyaltyError("Forbidden", 403, "FORBIDDEN");
    }
    if (red.status !== "pending") {
      throw new LoyaltyError(
        "Only pending redemptions can be cancelled",
        409,
        "NOT_PENDING"
      );
    }

    const [updated] = await tx
      .update(redemptions)
      .set({ status: "cancelled", updatedAt: now })
      .where(eq(redemptions.id, red.id))
      .returning();

    await writeAuditLog(tx as unknown as AppDatabase, {
      businessId: params.businessId,
      actorId: params.actorId,
      role: params.actorType,
      action: "redemption.cancelled",
      entityType: "redemption",
      entityId: red.id,
      ipHash: params.ipHash,
    });

    return updated;
  });
}

export async function fulfillRedemption(
  params: {
    businessId: string;
    redeemCode: string;
    actorType: "cashier" | "admin";
    actorId: string;
    now?: Date;
    ipHash?: string;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? getDb();
  const now = params.now ?? new Date();

  return db.transaction(async (tx) => {
    const { cfg } = await getBusinessAndSettingsTx(tx, params.businessId);

    const [red] = await tx
      .select()
      .from(redemptions)
      .where(
        and(
          eq(redemptions.businessId, params.businessId),
          eq(redemptions.redeemCode, params.redeemCode.trim().toUpperCase())
        )
      )
      .for("update");

    if (!red) {
      throw new LoyaltyError("Redemption code not found", 404, "REDEMPTION_NOT_FOUND");
    }
    if (red.status !== "pending") {
      throw new LoyaltyError(
        `Redemption already ${red.status}`,
        409,
        "REDEMPTION_NOT_PENDING"
      );
    }
    if (now >= red.expiresAt) {
      await tx
        .update(redemptions)
        .set({ status: "expired", updatedAt: now })
        .where(eq(redemptions.id, red.id));
      throw new LoyaltyError("Redemption claim window expired", 409, "REDEMPTION_EXPIRED");
    }

    const [cust] = await tx
      .select()
      .from(customers)
      .where(eq(customers.id, red.customerId))
      .for("update");

    if (!cust || cust.status !== "active" || cust.deletedAt) {
      throw new LoyaltyError("Customer account blocked or deleted", 403, "CUSTOMER_BLOCKED");
    }

    const [cycle] = await tx
      .select()
      .from(cardCycles)
      .where(eq(cardCycles.id, red.cycleId))
      .for("update");

    if (!cycle || cycle.status !== "complete") {
      throw new LoyaltyError("Associated cycle is not complete", 409, "CYCLE_INVALID");
    }

    const [fulfilled] = await tx
      .update(redemptions)
      .set({
        status: "fulfilled",
        fulfilledByType: params.actorType,
        fulfilledById: params.actorId,
        fulfilledAt: now,
        updatedAt: now,
      })
      .where(and(eq(redemptions.id, red.id), eq(redemptions.status, "pending")))
      .returning();

    await tx
      .update(cardCycles)
      .set({ status: "redeemed", updatedAt: now })
      .where(eq(cardCycles.id, cycle.id));

    // Reset card to 0 stamps on a brand new cycle (welcome stamp is NOT re-awarded)
    const [newCycle] = await tx
      .insert(cardCycles)
      .values({
        businessId: params.businessId,
        customerId: cust.id,
        status: "active",
        stampsCount: 0,
        stampsRequired: cfg.stampsRequired,
        startedAt: null,
        expiresAt: null,
      })
      .returning();

    const items = await tx
      .select()
      .from(redemptionItems)
      .where(eq(redemptionItems.redemptionId, red.id));

    await writeAuditLog(tx as unknown as AppDatabase, {
      businessId: params.businessId,
      actorId: params.actorId,
      role: params.actorType,
      action: "redemption.fulfilled",
      entityType: "redemption",
      entityId: red.id,
      after: {
        customerId: cust.id,
        newCycleId: newCycle?.id,
        items: items.map((i) => i.itemNameSnapshot),
      },
      ipHash: params.ipHash,
    });

    return { redemption: fulfilled, items, newCycle };
  });
}

/**
 * Batch expiry job for daily cron + reconciliation check.
 */
export async function runDailyExpiryAndReconcile(
  now = new Date(),
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? getDb();
  const businesses = await db.select().from(business);
  let expiredCount = 0;
  let mismatches = 0;

  for (const biz of businesses) {
    const staleCycles = await db
      .select({ id: cardCycles.id, customerId: cardCycles.customerId })
      .from(cardCycles)
      .where(
        and(
          eq(cardCycles.businessId, biz.id),
          inArray(cardCycles.status, ["active", "complete"])
        )
      );

    for (const sc of staleCycles) {
      const before = await db
        .select({ status: cardCycles.status })
        .from(cardCycles)
        .where(eq(cardCycles.id, sc.id))
        .limit(1);
      await db.transaction(async (tx) => {
        await syncCycleExpiryTx(tx, biz.id, sc.customerId, biz.timezone, now);
      });
      const after = await db
        .select({ status: cardCycles.status })
        .from(cardCycles)
        .where(eq(cardCycles.id, sc.id))
        .limit(1);
      if (before[0]?.status !== "expired" && after[0]?.status === "expired") {
        expiredCount += 1;
      }
    }

    // Reconcile stampsCount on open cycles against sum(stamp_events.delta)
    const openCycles = await db
      .select()
      .from(cardCycles)
      .where(
        and(
          eq(cardCycles.businessId, biz.id),
          inArray(cardCycles.status, ["active", "complete"])
        )
      );

    for (const cyc of openCycles) {
      const [sumRow] = await db
        .select({
          total: sql<number>`COALESCE(SUM(${stampEvents.delta}), 0)`,
        })
        .from(stampEvents)
        .where(eq(stampEvents.cycleId, cyc.id));
      const ledgerSum = Number(sumRow?.total ?? 0);
      if (ledgerSum !== cyc.stampsCount) {
        mismatches += 1;
      }
    }
  }

  return { expiredCount, mismatches };
}
