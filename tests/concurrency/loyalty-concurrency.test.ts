import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createRoleSession, ROLE_COOKIE_NAMES } from "@/server/auth/session";
import {
  adjustStamps,
  bulkVoidStamps,
  createPendingRedemption,
  fulfillRedemption,
  issueStamp,
} from "@/server/services/loyalty-engine";
import { registerCustomer } from "@/server/services/customer-service";
import {
  cardCycles,
  customers,
  rewardItems,
  settings,
  usersAdmin,
  usersCashier,
} from "@/server/db/schema";
import { POST as adminCustPost } from "@/app/api/admin/customers/route";
import { createTestDb, type TestDbContext } from "../helpers/test-db";

describe("Concurrency Suite (50 stamps, 20 redeems, parallel merge, parallel bulk void, parallel CSV import)", () => {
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
      })
      .where(eq(settings.businessId, ctx.businessId));
    const [cashier] = await ctx.db.select().from(usersCashier).limit(1);
    const [adm] = await ctx.db.select().from(usersAdmin).limit(1);
    cashierId = cashier!.id;
    adminId = adm!.id;
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it("50 simultaneous stamp requests for one customer result in exactly 1 stamp", async () => {
    if (ctx.isRealPg && ctx.pool) {
      // Prove the pool actually opens >= 10 distinct TCP PostgreSQL backend connections in parallel
      const pidRes = await Promise.all(
        Array.from({ length: 15 }, () =>
          ctx.pool!.query<{ pid: number }>("SELECT pg_backend_pid() AS pid, pg_sleep(0.05)")
        )
      );
      const distinctPids = new Set(pidRes.map((r) => r.rows[0]?.pid));
      console.log(
        `POOL_CHECK totalCount=${ctx.pool.totalCount} distinctBackendPids=${distinctPids.size}`
      );
      expect(ctx.pool.totalCount).toBeGreaterThanOrEqual(10);
      expect(distinctPids.size).toBeGreaterThanOrEqual(10);
    }

    const reg = await registerCustomer(
      {
        name: "Race Stamp User",
        phoneRaw: "9500050001",
        pin: "135790",
        acceptedTerms: true,
        ipHash: "race-ip-1",
      },
      ctx.db
    );

    const results = await Promise.allSettled(
      Array.from({ length: 50 }, (_, idx) =>
        issueStamp(
          {
            businessId: ctx.businessId,
            customerId: reg.customer.id,
            actorType: "cashier",
            actorId: cashierId,
            idempotencyKey: `race-stamp-${idx}`,
            billAmount: "450",
          },
          ctx.db
        )
      )
    );
    if (ctx.isRealPg && ctx.pool) {
      console.log(`POST_50_STAMPS_POOL totalCount=${ctx.pool.totalCount}`);
    }

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(49);

    const [cycle] = await ctx.db
      .select()
      .from(cardCycles)
      .where(eq(cardCycles.customerId, reg.customer.id));
    expect(cycle?.stampsCount).toBe(2);
  });

  it("20 simultaneous redemption confirmations fulfil exactly once", async () => {
    const reg = await registerCustomer(
      {
        name: "Race Redeem User",
        phoneRaw: "9500050002",
        pin: "246810",
        acceptedTerms: true,
        ipHash: "race-ip-2",
      },
      ctx.db
    );

    await adjustStamps(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        adminId,
        delta: 11,
        reason: "Concurrency test fill",
      },
      ctx.db
    );

    const items = await ctx.db
      .select()
      .from(rewardItems)
      .where(eq(rewardItems.businessId, ctx.businessId));

    const pending = await createPendingRedemption(
      {
        businessId: ctx.businessId,
        customerId: reg.customer.id,
        rewardItemIds: [items[0]!.id, items[1]!.id, items[2]!.id],
      },
      ctx.db
    );

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        fulfillRedemption(
          {
            businessId: ctx.businessId,
            redeemCode: pending.redemption.redeemCode,
            actorType: "cashier",
            actorId: cashierId,
          },
          ctx.db
        )
      )
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(19);
  });

  it("10 parallel bulk-void requests void target earn stamps exactly once", async () => {
    const c1 = await registerCustomer(
      { name: "Bulk Race 1", phoneRaw: "9500050011", pin: "123456", acceptedTerms: true, ipHash: "br1" },
      ctx.db
    );
    const c2 = await registerCustomer(
      { name: "Bulk Race 2", phoneRaw: "9500050012", pin: "123456", acceptedTerms: true, ipHash: "br2" },
      ctx.db
    );

    const s1 = await issueStamp(
      { businessId: ctx.businessId, customerId: c1.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "br-s1", billAmount: "450" },
      ctx.db
    );
    const s2 = await issueStamp(
      { businessId: ctx.businessId, customerId: c2.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "br-s2", billAmount: "450" },
      ctx.db
    );

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        bulkVoidStamps(
          {
            businessId: ctx.businessId,
            stampEventIds: [s1.event!.id, s2.event!.id],
            adminId,
            reason: "Parallel bulk void race",
          },
          ctx.db
        )
      )
    );

    const totalVoided = results.reduce((sum, r) => sum + r.voidedCount, 0);
    expect(totalVoided).toBe(2);

    const [cyc1] = await ctx.db.select().from(cardCycles).where(eq(cardCycles.customerId, c1.customer.id));
    const [cyc2] = await ctx.db.select().from(cardCycles).where(eq(cardCycles.customerId, c2.customer.id));
    expect(cyc1?.stampsCount).toBe(1);
    expect(cyc2?.stampsCount).toBe(1);
  });

  it("parallel duplicate-merge requests merge source stamps exactly once", async () => {
    const src = await registerCustomer(
      { name: "Merge Src", phoneRaw: "9500050021", pin: "123456", acceptedTerms: true, ipHash: "ms" },
      ctx.db
    );
    const tgt = await registerCustomer(
      { name: "Merge Tgt", phoneRaw: "9500050022", pin: "123456", acceptedTerms: true, ipHash: "mt" },
      ctx.db
    );

    const admSess = await createRoleSession(
      { businessId: ctx.businessId, role: "admin", userId: adminId, ipHash: "adm" },
      ctx.db
    );

    const mergeCalls = await Promise.all(
      Array.from({ length: 5 }, () =>
        adminCustPost(
          new Request("http://localhost:3000/api/admin/customers", {
            method: "POST",
            headers: {
              origin: "http://localhost:3000",
              cookie: `${ROLE_COOKIE_NAMES.admin}=${admSess.rawToken}`,
              "x-csrf-token": admSess.rawCsrfToken,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              action: "merge",
              sourceId: src.customer.id,
              targetId: tgt.customer.id,
            }),
          })
        )
      )
    );

    // Ensure target stampsCount did not multiply by 5 (1 welcome + 1 merged = 2, or serial idempotent)
    const [tgtCycle] = await ctx.db.select().from(cardCycles).where(eq(cardCycles.customerId, tgt.customer.id));
    expect(tgtCycle?.stampsCount).toBe(2);
    const [srcRow] = await ctx.db.select().from(customers).where(eq(customers.id, src.customer.id));
    expect(srcRow?.status).toBe("deleted");
    expect(mergeCalls.some((r) => r.status === 200)).toBe(true);
  });

  it("5 parallel overlapping CSV imports deduplicate phones cleanly via DB unique constraint", async () => {
    const admSess = await createRoleSession(
      { businessId: ctx.businessId, role: "admin", userId: adminId, ipHash: "adm2" },
      ctx.db
    );

    const batch = [
      { name: "Overlap A", phone: "9500050031" },
      { name: "Overlap B", phone: "9500050032" },
      { name: "Overlap C", phone: "9500050033" },
    ];

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        adminCustPost(
          new Request("http://localhost:3000/api/admin/customers", {
            method: "POST",
            headers: {
              origin: "http://localhost:3000",
              cookie: `${ROLE_COOKIE_NAMES.admin}=${admSess.rawToken}`,
              "x-csrf-token": admSess.rawCsrfToken,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ action: "import_csv", rows: batch }),
          })
        )
      )
    );

    const payloads = await Promise.all(
      responses.map((r) => r.json() as Promise<{ imported: number; skipped: number }>)
    );
    const totalImported = payloads.reduce((s, p) => s + p.imported, 0);
    expect(totalImported).toBe(3);
  });
});
