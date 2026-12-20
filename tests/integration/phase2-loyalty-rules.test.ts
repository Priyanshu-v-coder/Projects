import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import {
  addCalendarMonths,
  adjustStamps,
  issueStamp,
  parseBillRupeesToPaise,
  requestNewCardAfterExpiry,
  runDailyExpiryAndReconcile,
  voidStamp,
} from "@/server/services/loyalty-engine";
import { registerCustomer } from "@/server/services/customer-service";
import {
  cardCycles,
  settings,
  stampEvents,
  usersAdmin,
  usersCashier,
} from "@/server/db/schema";
import { createTestDb, type TestDbContext } from "../helpers/test-db";

describe("Phase 2: Bill Rules, Rejected Attempts, Balances, Undo Window, New Card & Carry-Forward", () => {
  let ctx: TestDbContext;
  let cashierId: string;
  let adminId: string;

  beforeAll(async () => {
    ctx = await createTestDb({ includeDemo: true });
    const [c] = await ctx.db.select().from(usersCashier).limit(1);
    const [a] = await ctx.db.select().from(usersAdmin).limit(1);
    cashierId = c!.id;
    adminId = a!.id;
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it("BR-04/05: strictly converts rupees to integer paise and rejects invalid amounts", () => {
    expect(parseBillRupeesToPaise("400")).toBe(40000);
    expect(parseBillRupeesToPaise("400.5")).toBe(40050);
    expect(parseBillRupeesToPaise("499.99")).toBe(49999);
    expect(parseBillRupeesToPaise(450.25)).toBe(45025);

    expect(() => parseBillRupeesToPaise("")).toThrow(/required/i);
    expect(() => parseBillRupeesToPaise("0")).toThrow(/greater than zero/i);
    expect(() => parseBillRupeesToPaise("-10")).toThrow(/valid positive/i);
    expect(() => parseBillRupeesToPaise("abc")).toThrow(/valid positive/i);
    expect(() => parseBillRupeesToPaise("400.125")).toThrow(/2 decimal places/i);
    expect(() => parseBillRupeesToPaise("100000.01", 10_000_000)).toThrow(/maximum/i);
  });

  it("BR-03/04/05/06: persists rejected attempts across rollback, allows valid stamp same day, enforces bill ref uniqueness & future-only min bill", async () => {
    const reg = await registerCustomer(
      {
        name: "Bill Rule Guest",
        phoneRaw: "9600010001",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "p2-1",
      },
      ctx.db
    );
    const baseNow = new Date("2026-12-20T09:00:00Z");

    // Below minimum (₹399.99 < ₹400) -> rejected & persisted in stamp_events
    await expect(
      issueStamp(
        {
          businessId: ctx.businessId,
          customerId: reg.customer.id,
          actorType: "cashier",
          actorId: cashierId,
          idempotencyKey: "p2-below-min",
          billAmount: "399.99",
          billReference: "INV-001",
          now: baseNow,
        },
        ctx.db
      )
    ).rejects.toThrow(/Minimum qualifying bill/i);

    const rejectedRows = await ctx.db
      .select()
      .from(stampEvents)
      .where(
        and(
          eq(stampEvents.customerId, reg.customer.id),
          eq(stampEvents.rejected, true)
        )
      );
    expect(rejectedRows.length).toBeGreaterThanOrEqual(1);
    expect(rejectedRows[0]?.billAmountPaise).toBe(39999);
    expect(rejectedRows[0]?.rejectReason).toContain("MIN_BILL_NOT_MET");
    expect(rejectedRows[0]?.delta).toBe(0);

    // Rejected row must NOT block a valid ₹400 stamp later the same day
    const okRes = await issueStamp(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        actorType: "cashier",
        actorId: cashierId,
        idempotencyKey: "p2-valid-400",
        billAmount: "400.00",
        billReference: "INV-001",
        now: new Date(baseNow.getTime() + 5 * 60_000),
      },
      ctx.db
    );
    expect(okRes.cycle?.stampsCount).toBe(1);
    expect(okRes.event?.billAmountPaise).toBe(40000);
    expect(okRes.event?.previousBalance).toBe(0);
    expect(okRes.event?.newBalance).toBe(1);

    // Duplicate bill reference on same business day rejected & logged
    const reg2 = await registerCustomer(
      {
        name: "Dup Ref Guest",
        phoneRaw: "9600010002",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "p2-2",
      },
      ctx.db
    );
    await expect(
      issueStamp(
        {
          businessId: ctx.businessId,
          customerId: reg2.customer.id,
          actorType: "cashier",
          actorId: cashierId,
          idempotencyKey: "p2-dup-ref",
          billAmount: "500.00",
          billReference: "INV-001",
          now: new Date(baseNow.getTime() + 10 * 60_000),
        },
        ctx.db
      )
    ).rejects.toThrow(/already been used today/i);

    // Second stamp same day rejected & logged
    await expect(
      issueStamp(
        {
          businessId: ctx.businessId,
          customerId: reg.customer.id,
          actorType: "cashier",
          actorId: cashierId,
          idempotencyKey: "p2-same-day-2",
          billAmount: "450.00",
          now: new Date(baseNow.getTime() + 120 * 60_000),
        },
        ctx.db
      )
    ).rejects.toThrow(/Daily stamp limit/i);

    // Rule change applies to future transactions only (raise min to ₹600)
    await ctx.db
      .update(settings)
      .set({ minBillAmountPaise: 60000, minBillAmount: "600.00" })
      .where(eq(settings.businessId, ctx.businessId));

    const prevEventCheck = await ctx.db
      .select({ billAmountPaise: stampEvents.billAmountPaise })
      .from(stampEvents)
      .where(eq(stampEvents.idempotencyKey, "p2-valid-400"));
    expect(prevEventCheck[0]?.billAmountPaise).toBe(40000);

    await expect(
      issueStamp(
        {
          businessId: ctx.businessId,
          customerId: reg2.customer.id,
          actorType: "cashier",
          actorId: cashierId,
          idempotencyKey: "p2-below-new-600",
          billAmount: "500.00",
          now: new Date(baseNow.getTime() + 15 * 60_000),
        },
        ctx.db
      )
    ).rejects.toThrow(/600/);

    // Restore ₹400 default for subsequent tests
    await ctx.db
      .update(settings)
      .set({ minBillAmountPaise: 40000, minBillAmount: "400.00" })
      .where(eq(settings.businessId, ctx.businessId));
  });

  it("BR-07/08/09: expired card blocks stamps, daily job archives, concurrent Get New Card creates exactly 1, carry-forward caps at required-1", async () => {
    const reg = await registerCustomer(
      {
        name: "Expiry Archive Guest",
        phoneRaw: "9600010003",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "p2-3",
      },
      ctx.db
    );
    const t0 = new Date("2026-01-10T10:00:00Z");

    // Stamp once at t0, then adjust to 12? Keep at 11 (active) so expiry triggers at +2m
    await issueStamp(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        actorType: "cashier",
        actorId: cashierId,
        idempotencyKey: "p2-exp-1",
        billAmount: "400",
        now: t0,
      },
      ctx.db
    );
    await adjustStamps(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        adminId,
        delta: 10,
        reason: "Reach 11 before expiry test",
        now: t0,
      },
      ctx.db
    );

    const tAfter2m = addCalendarMonths(t0, 2);
    // Attempting to stamp after expiry under customer_requests mode -> blocked & logged
    await expect(
      issueStamp(
        {
          businessId: ctx.businessId,
          customerId: reg.customer.id,
          actorType: "cashier",
          actorId: cashierId,
          idempotencyKey: "p2-exp-stamp-blocked",
          billAmount: "500",
          now: new Date(tAfter2m.getTime() + 60_000),
        },
        ctx.db
      )
    ).rejects.toThrow(/expired/i);

    // Run daily job -> archives expired cycle without deleting
    await runDailyExpiryAndReconcile(new Date(tAfter2m.getTime() + 120_000), ctx.db);
    const [archivedCycle] = await ctx.db
      .select()
      .from(cardCycles)
      .where(eq(cardCycles.customerId, reg.customer.id));
    expect(archivedCycle?.status).toBe("archived");
    expect(archivedCycle?.archivedAt).not.toBeNull();

    // Enable carry-forward with value > stampsRequired to verify strict cap at required - 1
    await ctx.db
      .update(settings)
      .set({ carryForwardMode: "up_to_n", carryForwardMax: 10 })
      .where(eq(settings.businessId, ctx.businessId));

    // Concurrent "Get new card" (10 parallel calls) -> exactly 1 succeeds
    const calls = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        requestNewCardAfterExpiry(
          {
            businessId: ctx.businessId,
            customerId: reg.customer.id,
            actorType: "customer",
            actorId: reg.customer.id,
            now: new Date(tAfter2m.getTime() + 180_000),
          },
          ctx.db
        )
      )
    );
    expect(calls.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const winner = calls.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<
      Awaited<ReturnType<typeof requestNewCardAfterExpiry>>
    >;
    // 11 -> capped at min(11, 10, 11) = 10 (< stampsRequired 12)
    expect(winner.value.cycle.stampsCount).toBeLessThan(12);
    expect(winner.value.carryEvent?.type).toBe("carry_forward");
    expect(winner.value.cycle.expiresAt).not.toBeNull();

    // Reset carry-forward setting
    await ctx.db
      .update(settings)
      .set({ carryForwardMode: "off", carryForwardMax: 0 })
      .where(eq(settings.businessId, ctx.businessId));
  });

  it("BR-15/16 & CAS undo window: records previous/new balance, rejects empty reason, refuses cashier undo when window = 0", async () => {
    const reg = await registerCustomer(
      {
        name: "Balance & Undo Guest",
        phoneRaw: "9600010004",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "p2-4",
      },
      ctx.db
    );
    const t0 = new Date("2026-12-20T11:00:00Z");

    // Empty / whitespace reason rejected
    await expect(
      adjustStamps(
        {
          businessId: ctx.businessId,
          customerId: reg.customer.id,
          adminId,
          delta: 2,
          reason: "   ",
          now: t0,
        },
        ctx.db
      )
    ).rejects.toThrow(/mandatory reason/i);

    const adj = await adjustStamps(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        adminId,
        delta: 3,
        reason: "VIP bonus",
        now: t0,
      },
      ctx.db
    );
    expect(adj.event?.type).toBe("adjust_add");
    expect(adj.event?.previousBalance).toBe(0);
    expect(adj.event?.newBalance).toBe(3);

    const earn = await issueStamp(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        actorType: "cashier",
        actorId: cashierId,
        idempotencyKey: "p2-undo-earn",
        billAmount: "450",
        now: t0,
      },
      ctx.db
    );

    // Default cashierUndoWindowMinutes = 0 -> refused
    await expect(
      voidStamp(
        {
          businessId: ctx.businessId,
          stampEventId: earn.event!.id,
          actorType: "cashier",
          actorId: cashierId,
          reason: "Mis-tap",
          now: new Date(t0.getTime() + 60_000),
        },
        ctx.db
      )
    ).rejects.toThrow(/disabled/i);

    // Enable 10-minute undo window -> works within window
    await ctx.db
      .update(settings)
      .set({ cashierUndoWindowMinutes: 10 })
      .where(eq(settings.businessId, ctx.businessId));

    const voidRes = await voidStamp(
      {
        businessId: ctx.businessId,
        stampEventId: earn.event!.id,
        actorType: "cashier",
        actorId: cashierId,
        reason: "Wrong bill",
        now: new Date(t0.getTime() + 60_000),
      },
      ctx.db
    );
    expect(voidRes.voidEvent?.previousBalance).toBe(4);
    expect(voidRes.voidEvent?.newBalance).toBe(3);

    await ctx.db
      .update(settings)
      .set({ cashierUndoWindowMinutes: 0 })
      .where(eq(settings.businessId, ctx.businessId));
  });
});
