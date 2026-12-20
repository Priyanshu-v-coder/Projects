import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  adjustStamps,
  cancelPendingRedemption,
  createPendingRedemption,
  fulfillRedemption,
  issueStamp,
  LoyaltyError,
  runDailyExpiryAndReconcile,
  voidStamp,
} from "@/server/services/loyalty-engine";
import {
  getCustomerCardView,
  registerCustomer,
} from "@/server/services/customer-service";
import {
  cardCycles,
  rewardItems,
  settings,
  stampEvents,
  usersCashier,
} from "@/server/db/schema";
import { createTestDb, type TestDbContext } from "../helpers/test-db";

describe("Phase 3: Loyalty Engine Rules, Expiry, Void, Catalog & Redemption", () => {
  let ctx: TestDbContext;
  let cashierId: string;
  let adminId: string;

  beforeAll(async () => {
    ctx = await createTestDb({ includeDemo: true });
    await ctx.db
      .update(settings)
      .set({
        welcomeStampEnabled: true,
        minBillAmountPaise: 0,
        minBillAmount: "0",
        cashierUndoWindowMinutes: 10,
        newCardMode: "automatic_on_next_visit",
      })
      .where(eq(settings.businessId, ctx.businessId));
    const [cashier] = await ctx.db.select().from(usersCashier).limit(1);
    cashierId = cashier!.id;
    const { usersAdmin } = await import("@/server/db/schema");
    const [adm] = await ctx.db.select().from(usersAdmin).limit(1);
    adminId = adm!.id;
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it("enforces welcome stamp, daily limit, 60-min midnight cooldown, idempotency & void window", async () => {
    const day1 = new Date("2026-12-01T18:15:00.000Z"); // 23:45 IST
    const reg = await registerCustomer(
      {
        name: "Neha Test",
        phoneRaw: "9811122233",
        pin: "456789",
        acceptedTerms: true,
        ipHash: "iphash1",
        now: day1,
      },
      ctx.db
    );
    expect(reg.cycle?.stampsCount).toBe(1); // Welcome stamp

    // First earn stamp on Dec 1 IST
    const s1 = await issueStamp(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        actorType: "cashier",
        actorId: cashierId,
        idempotencyKey: "idem-neha-1",
        billAmount: "450",
        now: day1,
      },
      ctx.db
    );
    expect(s1.cycle?.stampsCount).toBe(2);

    // Idempotent replay with same key does NOT add another stamp
    const replay = await issueStamp(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        actorType: "cashier",
        actorId: cashierId,
        idempotencyKey: "idem-neha-1",
        billAmount: "450",
        now: day1,
      },
      ctx.db
    );
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.cycle?.stampsCount).toBe(2);

    // Second stamp same IST day with new key fails DAILY_LIMIT_REACHED
    await expect(
      issueStamp(
        {
          businessId: ctx.businessId,
          customerId: reg.customer.id,
          actorType: "cashier",
          actorId: cashierId,
          idempotencyKey: "idem-neha-2",
          billAmount: "450",
          now: new Date(day1.getTime() + 5 * 60_000),
        },
        ctx.db
      )
    ).rejects.toMatchObject({ status: 409, code: "DAILY_LIMIT_REACHED" });

    // Cross midnight into Dec 2 IST (20 min later) -> still blocked by 60-min cooldown!
    await expect(
      issueStamp(
        {
          businessId: ctx.businessId,
          customerId: reg.customer.id,
          actorType: "cashier",
          actorId: cashierId,
          idempotencyKey: "idem-neha-3",
          billAmount: "450",
          now: new Date(day1.getTime() + 20 * 60_000),
        },
        ctx.db
      )
    ).rejects.toMatchObject({ status: 409, code: "COOLDOWN_ACTIVE" });

    // Void within 10 min succeeds
    const voided = await voidStamp(
      {
        businessId: ctx.businessId,
        stampEventId: s1.event!.id,
        actorType: "cashier",
        actorId: cashierId,
        reason: "Wrong customer",
        now: new Date(day1.getTime() + 3 * 60_000),
      },
      ctx.db
    );
    expect(voided.cycle?.stampsCount).toBe(1);

    // After void, customer can be stamped again that same day
    const sAfterVoid = await issueStamp(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        actorType: "cashier",
        actorId: cashierId,
        idempotencyKey: "idem-neha-4",
        billAmount: "450",
        now: new Date(day1.getTime() + 65 * 60_000),
      },
      ctx.db
    );
    expect(sAfterVoid.cycle?.stampsCount).toBe(2);

    // Cashier void after 10 min is rejected
    await expect(
      voidStamp(
        {
          businessId: ctx.businessId,
          stampEventId: sAfterVoid.event!.id,
          actorType: "cashier",
          actorId: cashierId,
          reason: "Too late",
          now: new Date(day1.getTime() + 80 * 60_000),
        },
        ctx.db
      )
    ).rejects.toMatchObject({ status: 403, code: "VOID_WINDOW_EXPIRED" });
  });

  it("enforces staff phone blocklist for cashiers", async () => {
    const reg = await registerCustomer(
      {
        name: "Staff Member",
        phoneRaw: "9898989898",
        pin: "112233",
        acceptedTerms: true,
        ipHash: "iphash2",
      },
      ctx.db
    );
    await ctx.db
      .update(settings)
      .set({ staffPhoneBlocklist: ["+919898989898"] })
      .where(eq(settings.businessId, ctx.businessId));

    await expect(
      issueStamp(
        {
          businessId: ctx.businessId,
          customerId: reg.customer.id,
          actorType: "cashier",
          actorId: cashierId,
          idempotencyKey: "idem-blocklist-1",
          billAmount: "450",
        },
        ctx.db
      )
    ).rejects.toMatchObject({ status: 403, code: "STAFF_BLOCKLIST" });
  });

  it("locks card at 12/12, enforces 3 distinct active items, snapshots names, and resets to 0 without welcome stamp", async () => {
    const t0 = new Date("2026-12-01T06:00:00.000Z");
    const reg = await registerCustomer(
      {
        name: "Full Card User",
        phoneRaw: "9700011122",
        pin: "223344",
        acceptedTerms: true,
        ipHash: "iphash3",
        now: t0,
      },
      ctx.db
    );

    // Admin adjusts +11 to reach 12/12
    const adj = await adjustStamps(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        adminId,
        delta: 11,
        reason: "Migration balance",
        now: t0,
      },
      ctx.db
    );
    expect(adj.cycle?.stampsCount).toBe(12);
    expect(adj.cycle?.status).toBe("complete");

    // Stamp #13 blocked when card is complete
    await expect(
      issueStamp(
        {
          businessId: ctx.businessId,
          customerId: reg.customer.id,
          actorType: "cashier",
          actorId: cashierId,
          idempotencyKey: "idem-over-12",
          billAmount: "450",
          now: new Date("2026-12-05T06:00:00.000Z"),
        },
        ctx.db
      )
    ).rejects.toMatchObject({ status: 409, code: "CARD_COMPLETE" });

    const items = await ctx.db
      .select()
      .from(rewardItems)
      .where(eq(rewardItems.businessId, ctx.businessId));
    expect(items.length).toBeGreaterThanOrEqual(10);

    // Selecting duplicate items or wrong count fails
    await expect(
      createPendingRedemption(
        {
          businessId: ctx.businessId,
          customerId: reg.customer.id,
          rewardItemIds: [items[0]!.id, items[0]!.id, items[1]!.id],
          now: t0,
        },
        ctx.db
      )
    ).rejects.toThrow(LoyaltyError);

    // Valid 3 distinct items
    const pending = await createPendingRedemption(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        rewardItemIds: [items[0]!.id, items[1]!.id, items[2]!.id],
        now: t0,
      },
      ctx.db
    );
    expect(pending.items).toHaveLength(3);

    // Cancel and re-create test
    await cancelPendingRedemption(
      {
        businessId: ctx.businessId,
        redemptionId: pending.redemption.id,
        actorType: "customer",
        actorId: reg.customer.id,
      },
      ctx.db
    );

    const pending2 = await createPendingRedemption(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        rewardItemIds: [items[3]!.id, items[4]!.id, items[5]!.id],
        now: t0,
      },
      ctx.db
    );

    // Soft-delete item #3 after selection — fulfillment still succeeds and preserves snapshot!
    await ctx.db
      .update(rewardItems)
      .set({ isActive: false, deletedAt: new Date() })
      .where(eq(rewardItems.id, items[3]!.id));

    const fulfilled = await fulfillRedemption(
      {
        businessId: ctx.businessId,
        redeemCode: pending2.redemption.redeemCode,
        actorType: "cashier",
        actorId: cashierId,
        now: new Date(t0.getTime() + 60_000),
      },
      ctx.db
    );
    expect(fulfilled.redemption?.status).toBe("fulfilled");
    // New cycle starts at 0 stamps (welcome stamp NOT re-granted)
    expect(fulfilled.newCycle?.stampsCount).toBe(0);
    expect(fulfilled.newCycle?.startedAt).toBeNull();
    expect(fulfilled.items.map((i) => i.itemNameSnapshot)).toContain(items[3]!.name);

    // Restore item #3 active
    await ctx.db
      .update(rewardItems)
      .set({ isActive: true, deletedAt: null })
      .where(eq(rewardItems.id, items[3]!.id));
  });

  it("expires active stamps after 2 months (clock mock), preserves history, and starts fresh cycle on next visit", async () => {
    const start = new Date("2026-01-10T06:00:00.000Z");
    const reg = await registerCustomer(
      {
        name: "Expiry User",
        phoneRaw: "9655544433",
        pin: "998877",
        acceptedTerms: true,
        ipHash: "iphash4",
        now: start,
      },
      ctx.db
    );

    // Add 1 purchase stamp on Jan 11
    await issueStamp(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        actorType: "cashier",
        actorId: cashierId,
        idempotencyKey: "idem-exp-1",
        billAmount: "450",
        now: new Date("2026-01-11T06:00:00.000Z"),
      },
      ctx.db
    );

    // Advance +2 months + 1 day -> March 11, 2026
    const afterTwoMonths = new Date("2026-03-11T06:00:00.000Z");
    const view = await getCustomerCardView(
      reg.customer.id,
      ctx.businessId,
      afterTwoMonths,
      ctx.db
    );
    expect(view.cycle).toBeNull();
    expect(view.recentlyExpired).toBe(true);

    // History still contains welcome + earn + expire events
    const events = await ctx.db
      .select()
      .from(stampEvents)
      .where(eq(stampEvents.customerId, reg.customer.id));
    expect(events.some((e) => e.type === "expire" && e.delta === -2)).toBe(true);

    // Next stamp starts a brand-new cycle at 1 stamp
    const nextVisit = await issueStamp(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        actorType: "cashier",
        actorId: cashierId,
        idempotencyKey: "idem-exp-fresh",
        billAmount: "450",
        now: afterTwoMonths,
      },
      ctx.db
    );
    expect(nextVisit.cycle?.stampsCount).toBe(1);

    // Verify reconciliation check reports 0 mismatches
    const recon = await runDailyExpiryAndReconcile(afterTwoMonths, ctx.db);
    expect(recon.mismatches).toBe(0);
    // Clean up card_cycles sanity
    const cycles = await ctx.db
      .select()
      .from(cardCycles)
      .where(eq(cardCycles.customerId, reg.customer.id));
    expect(cycles.length).toBe(2);
  });
});
