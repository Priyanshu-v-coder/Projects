import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  addCalendarMonths,
  adjustStamps,
  issueStamp,
  requestNewCardAfterExpiry,
  runDailyExpiryAndReconcile,
} from "@/server/services/loyalty-engine";
import { registerCustomer } from "@/server/services/customer-service";
import {
  cardCycles,
  settings,
  usersAdmin,
  usersCashier,
} from "@/server/db/schema";
import { createTestDb, type TestDbContext } from "../helpers/test-db";

describe("Phase 2 Follow-Ups (TRUE Defaults, dailyLimitEnabled=false, IST Timezone, Archived New-Card, Owner Manual)", () => {
  let ctx: TestDbContext;
  let cashierId: string;
  let adminId: string;

  beforeAll(async () => {
    // ZERO fixture overrides — runs at TRUE SRS v2 production seed defaults!
    ctx = await createTestDb({ includeDemo: true });
    const [c] = await ctx.db.select().from(usersCashier).limit(1);
    const [a] = await ctx.db.select().from(usersAdmin).limit(1);
    cashierId = c!.id;
    adminId = a!.id;
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it("TRUE DEFAULTS: bill 399.99 rejected, 400 accepted, negative rejected, huge rejected, duplicate bill ref rejected, empty/whitespace reason rejected", async () => {
    const [cfg] = await ctx.db
      .select()
      .from(settings)
      .where(eq(settings.businessId, ctx.businessId));
    expect(cfg?.minBillAmountPaise).toBe(40000);
    expect(cfg?.welcomeStampEnabled).toBe(false);
    expect(cfg?.dailyLimitEnabled).toBe(true);
    expect(cfg?.cashierUndoWindowMinutes).toBe(0);

    const reg = await registerCustomer(
      { name: "True Default A", phoneRaw: "9700010001", pin: "123456", acceptedTerms: true, ipHash: "td-1" },
      ctx.db
    );
    const reg2 = await registerCustomer(
      { name: "True Default B", phoneRaw: "9700010002", pin: "123456", acceptedTerms: true, ipHash: "td-2" },
      ctx.db
    );
    const t0 = new Date("2026-12-20T06:00:00Z");

    // 399.99 rejected
    await expect(
      issueStamp(
        { businessId: ctx.businessId, customerId: reg.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "td-399", billAmount: "399.99", now: t0 },
        ctx.db
      )
    ).rejects.toMatchObject({ code: "MIN_BILL_NOT_MET" });

    // negative rejected
    await expect(
      issueStamp(
        { businessId: ctx.businessId, customerId: reg.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "td-neg", billAmount: "-50", now: t0 },
        ctx.db
      )
    ).rejects.toMatchObject({ code: "INVALID_BILL_AMOUNT" });

    // huge (> ₹1,00,000 max) rejected
    await expect(
      issueStamp(
        { businessId: ctx.businessId, customerId: reg.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "td-huge", billAmount: "200000", now: t0 },
        ctx.db
      )
    ).rejects.toMatchObject({ code: "BILL_ABOVE_MAX" });

    // 400.00 accepted
    const ok = await issueStamp(
      { businessId: ctx.businessId, customerId: reg.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "td-400", billAmount: "400.00", billReference: "RCPT-400", now: t0 },
      ctx.db
    );
    expect(ok.cycle?.stampsCount).toBe(1);

    // duplicate bill reference rejected
    await expect(
      issueStamp(
        { businessId: ctx.businessId, customerId: reg2.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "td-dup-ref", billAmount: "500.00", billReference: "RCPT-400", now: new Date(t0.getTime() + 60_000) },
        ctx.db
      )
    ).rejects.toMatchObject({ code: "DUPLICATE_BILL_REFERENCE" });

    // empty / whitespace adjustment reason rejected
    await expect(
      adjustStamps(
        { businessId: ctx.businessId, customerId: reg.customer.id, adminId, delta: 1, reason: "", now: t0 },
        ctx.db
      )
    ).rejects.toMatchObject({ code: "REASON_REQUIRED" });
    await expect(
      adjustStamps(
        { businessId: ctx.businessId, customerId: reg.customer.id, adminId, delta: 1, reason: "   \t\n  ", now: t0 },
        ctx.db
      )
    ).rejects.toMatchObject({ code: "REASON_REQUIRED" });
  });

  it("Owner manual stamp does NOT consume daily limit (default policy, logged as manual)", async () => {
    const reg = await registerCustomer(
      { name: "Manual Policy Guest", phoneRaw: "9700010003", pin: "123456", acceptedTerms: true, ipHash: "td-3" },
      ctx.db
    );
    const t0 = new Date("2026-12-20T08:00:00Z");

    const manual = await issueStamp(
      { businessId: ctx.businessId, customerId: reg.customer.id, actorType: "admin", actorId: adminId, idempotencyKey: "td-manual-1", now: t0 },
      ctx.db
    );
    expect(manual.event?.reason).toBe("Manual owner stamp");
    expect(manual.event?.dailyLimitEnforced).toBe(false);

    // Customer can STILL receive their normal cashier stamp on the same day after cooldown
    const purchase = await issueStamp(
      { businessId: ctx.businessId, customerId: reg.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "td-after-manual", billAmount: "450", now: new Date(t0.getTime() + 65 * 60_000) },
      ctx.db
    );
    expect(purchase.cycle?.stampsCount).toBe(2);
    expect(purchase.event?.dailyLimitEnforced).toBe(true);
  });

  it("Asia/Kolkata timezone: 23:59 IST and 00:01 IST next day count as two different local days; same local day is blocked", async () => {
    const reg = await registerCustomer(
      { name: "IST Boundary Guest", phoneRaw: "9700010004", pin: "123456", acceptedTerms: true, ipHash: "td-4" },
      ctx.db
    );
    // 23:59 IST on Dec 20 = 18:29 UTC on Dec 20
    const ist2359 = new Date("2026-12-20T18:29:00.000Z");
    // 00:01 IST on Dec 21 = 18:31 UTC on Dec 20 (only 2 min apart -> test with minStampGapMinutes=0 for pure day boundary!)
    const ist0001 = new Date("2026-12-20T18:31:00.000Z");
    const istSameDay = new Date("2026-12-20T18:20:00.000Z"); // 23:50 IST on Dec 20

    await ctx.db
      .update(settings)
      .set({ minStampGapMinutes: 0 })
      .where(eq(settings.businessId, ctx.businessId));

    const first = await issueStamp(
      { businessId: ctx.businessId, customerId: reg.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "ist-1", billAmount: "400", now: istSameDay },
      ctx.db
    );
    expect(first.event?.localDate).toBe("2026-12-20");

    // 23:59 IST same local day -> blocked
    await expect(
      issueStamp(
        { businessId: ctx.businessId, customerId: reg.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "ist-same-day", billAmount: "400", now: ist2359 },
        ctx.db
      )
    ).rejects.toMatchObject({ code: "DAILY_LIMIT_REACHED" });

    // 00:01 IST next local day -> accepted
    const nextDay = await issueStamp(
      { businessId: ctx.businessId, customerId: reg.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "ist-next-day", billAmount: "400", now: ist0001 },
      ctx.db
    );
    expect(nextDay.event?.localDate).toBe("2026-12-21");
    expect(nextDay.cycle?.stampsCount).toBe(2);

    await ctx.db
      .update(settings)
      .set({ minStampGapMinutes: 60 })
      .where(eq(settings.businessId, ctx.businessId));
  });

  it("dailyLimitEnabled = false: two earn stamps on the same local day both succeed", async () => {
    const reg = await registerCustomer(
      { name: "No Daily Limit Guest", phoneRaw: "9700010005", pin: "123456", acceptedTerms: true, ipHash: "td-5" },
      ctx.db
    );
    await ctx.db
      .update(settings)
      .set({ dailyLimitEnabled: false, minStampGapMinutes: 0 })
      .where(eq(settings.businessId, ctx.businessId));

    const t0 = new Date("2026-12-20T09:00:00Z");
    const s1 = await issueStamp(
      { businessId: ctx.businessId, customerId: reg.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "ndl-1", billAmount: "400", now: t0 },
      ctx.db
    );
    const s2 = await issueStamp(
      { businessId: ctx.businessId, customerId: reg.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "ndl-2", billAmount: "420", now: new Date(t0.getTime() + 60_000) },
      ctx.db
    );
    expect(s1.event?.dailyLimitEnforced).toBe(false);
    expect(s2.event?.dailyLimitEnforced).toBe(false);
    expect(s2.cycle?.stampsCount).toBe(2);

    await ctx.db
      .update(settings)
      .set({ dailyLimitEnabled: true, minStampGapMinutes: 60 })
      .where(eq(settings.businessId, ctx.businessId));
  });

  it("Archived card + Get new card works under BOTH new_card_mode values", async () => {
    for (const mode of ["customer_requests", "automatic_on_next_visit"] as const) {
      await ctx.db
        .update(settings)
        .set({ newCardMode: mode })
        .where(eq(settings.businessId, ctx.businessId));

      const reg = await registerCustomer(
        {
          name: `Archive Mode ${mode}`,
          phoneRaw: mode === "customer_requests" ? "9700010006" : "9700010007",
          pin: "123456",
          acceptedTerms: true,
          ipHash: `am-${mode}`,
        },
        ctx.db
      );
      const t0 = new Date("2026-01-05T10:00:00Z");
      await issueStamp(
        { businessId: ctx.businessId, customerId: reg.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: `am-s1-${mode}`, billAmount: "400", now: t0 },
        ctx.db
      );
      const after2m = new Date(addCalendarMonths(t0, 2).getTime() + 60_000);
      await runDailyExpiryAndReconcile(after2m, ctx.db);

      const [archived] = await ctx.db
        .select()
        .from(cardCycles)
        .where(eq(cardCycles.customerId, reg.customer.id));
      expect(archived?.status).toBe("archived");

      const newCard = await requestNewCardAfterExpiry(
        {
          businessId: ctx.businessId,
          customerId: reg.customer.id,
          actorType: "customer",
          actorId: reg.customer.id,
          now: new Date(after2m.getTime() + 60_000),
        },
        ctx.db
      );
      expect(newCard.cycle.status).toBe("active");
      expect(newCard.cycle.carriedForwardFromCycleId).toBe(archived?.id);
    }

    await ctx.db
      .update(settings)
      .set({ newCardMode: "customer_requests" })
      .where(eq(settings.businessId, ctx.businessId));
  });
});
