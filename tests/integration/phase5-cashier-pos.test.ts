import crypto from "crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as cashierRecentGet } from "@/app/api/cashier/recent/route";
import { GET as cashierSearchGet } from "@/app/api/cashier/search/route";
import { POST as cashierStampPost } from "@/app/api/cashier/stamp/route";
import { POST as cashierVoidPost } from "@/app/api/cashier/void/route";
import { POST as cashierFulfillPost } from "@/app/api/cashier/redemptions/[code]/fulfill/route";
import { hashPassword } from "@/server/auth/password";
import { createRoleSession, ROLE_COOKIE_NAMES, ROLE_CSRF_COOKIE_NAMES } from "@/server/auth/session";
import {
  cardCycles,
  customers,
  rewardItems,
  settings,
  stampEvents,
  usersCashier,
} from "@/server/db/schema";
import { registerCustomer } from "@/server/services/customer-service";
import {
  adjustStamps,
  createPendingRedemption,
} from "@/server/services/loyalty-engine";
import { createTestDb, type TestDbContext } from "../helpers/test-db";

let ctx: TestDbContext;
let cashierIds: string[] = [];
let cashierCookies: Array<{ cookie: string; csrf: string }> = [];

function reqWithCookie(
  url: string,
  auth: { cookie: string; csrf: string },
  init?: RequestInit
) {
  return new Request(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      cookie: auth.cookie,
      "x-csrf-token": auth.csrf,
      ...(init?.headers ?? {}),
    },
  });
}

describe("Phase 5: Cashier PWA Rules (CAS-01..15) & Concurrency", () => {
  beforeAll(async () => {
    ctx = await createTestDb();
    const pwHash = await hashPassword("CashierPass!234");
    const inserted = await ctx.db
      .insert(usersCashier)
      .values(
        Array.from({ length: 5 }, (_, i) => ({
          businessId: ctx.businessId,
          name: `Counter Staff ${i + 1}`,
          username: `pos_cashier_${i + 1}`,
          passwordHash: pwHash,
          isActive: true,
        }))
      )
      .returning();

    cashierIds = inserted.map((c) => c.id);
    for (const c of inserted) {
      const s = await createRoleSession(
        {
          businessId: ctx.businessId,
          role: "cashier",
          userId: c.id,
          ipHash: "test-ip",
        },
        ctx.db
      );
      cashierCookies.push({
        cookie: `${ROLE_COOKIE_NAMES.cashier}=${s.rawToken}; ${ROLE_CSRF_COOKIE_NAMES.cashier}=${s.rawCsrfToken}`,
        csrf: s.rawCsrfToken,
      });
    }
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it("CAS-03/04/05: refuses mobile search when OFF (403), allows code lookup, masks phone only when ON, and never leaks PIN", async () => {
    const { customer } = await registerCustomer(
      {
        name: "Riya Lookup",
        phoneRaw: "9810011223",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "ip-1",
      },
      ctx.db
    );

    // Default: cashier_can_search_by_mobile = false -> identical 404 for mobile, malformed, and unknown codes
    const mobileBlocked = await cashierSearchGet(
      reqWithCookie(
        "http://localhost:3000/api/cashier/search?q=9810011223",
        cashierCookies[0]!
      )
    );
    expect(mobileBlocked.status).toBe(404);
    const blockedJson = (await mobileBlocked.json()) as { error?: string; code?: string };
    expect(blockedJson.code).toBe("CODE_NOT_FOUND");

    const malformedRes = await cashierSearchGet(
      reqWithCookie(
        "http://localhost:3000/api/cashier/search?q=BADCODE123",
        cashierCookies[0]!
      )
    );
    expect(malformedRes.status).toBe(404);
    const malformedJson = (await malformedRes.json()) as { error?: string; code?: string };
    expect(malformedJson).toEqual(blockedJson);

    // Valid check-digit format but unknown code -> identical 404 body
    const unknownValid = "000000000" + (customer.memberCode.slice(-1) === "0" ? "1" : "0");
    const unknownRes = await cashierSearchGet(
      reqWithCookie(
        `http://localhost:3000/api/cashier/search?q=${unknownValid}`,
        cashierCookies[0]!
      )
    );
    expect(unknownRes.status).toBe(404);
    expect(await unknownRes.json()).toEqual(blockedJson);

    // Member code lookup succeeds; phone unmasked by default; no pinHash exposed
    const codeOk = await cashierSearchGet(
      reqWithCookie(
        `http://localhost:3000/api/cashier/search?q=${customer.memberCode}`,
        cashierCookies[0]!
      )
    );
    expect(codeOk.status).toBe(200);
    const codeJson = (await codeOk.json()) as {
      customer: Record<string, unknown>;
      eligible: boolean;
    };
    expect(codeJson.eligible).toBe(true);
    expect(codeJson.customer.maskedPhone).toBe("+919810011223");
    expect(codeJson.customer.pinHash).toBeUndefined();

    // Turn ON maskMobileForCashier & cashierCanSearchByMobile
    await ctx.db
      .update(settings)
      .set({ maskMobileForCashier: true, cashierCanSearchByMobile: true })
      .where(eq(settings.businessId, ctx.businessId));

    const mobileOk = await cashierSearchGet(
      reqWithCookie(
        "http://localhost:3000/api/cashier/search?q=9810011223",
        cashierCookies[0]!
      )
    );
    expect(mobileOk.status).toBe(200);
    const maskedJson = (await mobileOk.json()) as {
      customer: { maskedPhone: string };
    };
    expect(maskedJson.customer.maskedPhone).toContain("•");

    // Restore defaults
    await ctx.db
      .update(settings)
      .set({ maskMobileForCashier: false, cashierCanSearchByMobile: false })
      .where(eq(settings.businessId, ctx.businessId));
  });

  it("CAS-06: clearly refuses deactivated, expired, and archived cards", async () => {
    const { customer } = await registerCustomer(
      {
        name: "State Check Guest",
        phoneRaw: "9810022334",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "ip-2",
      },
      ctx.db
    );

    // Mark cycle expired
    await ctx.db
      .update(cardCycles)
      .set({ status: "expired" })
      .where(eq(cardCycles.customerId, customer.id));
    const expRes = await cashierSearchGet(
      reqWithCookie(
        `http://localhost:3000/api/cashier/search?q=${customer.memberCode}`,
        cashierCookies[0]!
      )
    );
    const expJson = (await expRes.json()) as { eligible: boolean; cardStatus: string };
    expect(expJson.eligible).toBe(false);
    expect(expJson.cardStatus).toBe("expired");

    // Mark cycle archived
    await ctx.db
      .update(cardCycles)
      .set({ status: "archived" })
      .where(eq(cardCycles.customerId, customer.id));
    const archRes = await cashierSearchGet(
      reqWithCookie(
        `http://localhost:3000/api/cashier/search?q=${customer.memberCode}`,
        cashierCookies[0]!
      )
    );
    const archJson = (await archRes.json()) as { eligible: boolean; cardStatus: string };
    expect(archJson.eligible).toBe(false);
    expect(archJson.cardStatus).toBe("archived");

    // Block/deactivate customer
    await ctx.db
      .update(customers)
      .set({ status: "blocked" })
      .where(eq(customers.id, customer.id));
    const blkRes = await cashierSearchGet(
      reqWithCookie(
        `http://localhost:3000/api/cashier/search?q=${customer.memberCode}`,
        cashierCookies[0]!
      )
    );
    const blkJson = (await blkRes.json()) as { eligible: boolean; blockCode: string };
    expect(blkJson.eligible).toBe(false);
    expect(blkJson.blockCode).toBe("CUSTOMER_BLOCKED");
  });

  it("CAS-07..13: validates bill amounts, logs rejected attempts without consuming daily limit, supports idempotent retry, and blocks duplicate bill refs", async () => {
    await ctx.db
      .update(settings)
      .set({ requireBillReference: true, minBillAmountPaise: 40000 })
      .where(eq(settings.businessId, ctx.businessId));

    const { customer } = await registerCustomer(
      {
        name: "Bill Rule Guest",
        phoneRaw: "9810033445",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "ip-3",
      },
      ctx.db
    );

    const badBills = ["399.99", "-5", "0", "400.123", "99999999"];
    for (const bill of badBills) {
      const res = await cashierStampPost(
        reqWithCookie("http://localhost:3000/api/cashier/stamp", cashierCookies[0]!, {
          method: "POST",
          body: JSON.stringify({
            customerId: customer.id,
            idempotencyKey: crypto.randomUUID(),
            billAmount: bill,
            billReference: `REF-${crypto.randomUUID().slice(0, 6)}`,
          }),
        })
      );
      expect(res.status, `Expected rejection for bill=${bill}`).toBeGreaterThanOrEqual(400);
    }

    // Rejected attempts persisted but do NOT block valid 400.00 bill
    const idem = `idem-${crypto.randomUUID()}`;
    const ok1 = await cashierStampPost(
      reqWithCookie("http://localhost:3000/api/cashier/stamp", cashierCookies[0]!, {
        method: "POST",
        body: JSON.stringify({
          customerId: customer.id,
          idempotencyKey: idem,
          billAmount: "400.00",
          billReference: "INV-1001",
        }),
      })
    );
    expect(ok1.status).toBe(200);
    const ok1Json = (await ok1.json()) as { cycle: { stampsCount: number } };
    expect(ok1Json.cycle.stampsCount).toBe(1);

    // Idempotent retry with SAME key and SAME payload returns 200 without double stamping
    const retry = await cashierStampPost(
      reqWithCookie("http://localhost:3000/api/cashier/stamp", cashierCookies[0]!, {
        method: "POST",
        body: JSON.stringify({
          customerId: customer.id,
          idempotencyKey: idem,
          billAmount: "400.00",
          billReference: "INV-1001",
        }),
      })
    );
    expect(retry.status).toBe(200);
    const retryJson = (await retry.json()) as { cycle: { stampsCount: number } };
    expect(retryJson.cycle.stampsCount).toBe(1);

    // Idempotent key reused with DIFFERENT payload -> 409 IDEMPOTENCY_KEY_REUSED
    const retryMismatch = await cashierStampPost(
      reqWithCookie("http://localhost:3000/api/cashier/stamp", cashierCookies[0]!, {
        method: "POST",
        body: JSON.stringify({
          customerId: customer.id,
          idempotencyKey: idem,
          billAmount: "550.00",
          billReference: "INV-1001",
        }),
      })
    );
    expect(retryMismatch.status).toBe(409);
    const mismatchJson = (await retryMismatch.json()) as { code?: string };
    expect(mismatchJson.code).toBe("IDEMPOTENCY_KEY_REUSED");

    // Second stamp same day blocked
    const dupDay = await cashierStampPost(
      reqWithCookie("http://localhost:3000/api/cashier/stamp", cashierCookies[0]!, {
        method: "POST",
        body: JSON.stringify({
          customerId: customer.id,
          idempotencyKey: crypto.randomUUID(),
          billAmount: "500.00",
          billReference: "INV-1002",
        }),
      })
    );
    expect(dupDay.status).toBeGreaterThanOrEqual(400);

    // Duplicate bill reference on another customer rejected
    const { customer: other } = await registerCustomer(
      {
        name: "Other Guest",
        phoneRaw: "9810044556",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "ip-4",
      },
      ctx.db
    );
    const dupRef = await cashierStampPost(
      reqWithCookie("http://localhost:3000/api/cashier/stamp", cashierCookies[0]!, {
        method: "POST",
        body: JSON.stringify({
          customerId: other.id,
          idempotencyKey: crypto.randomUUID(),
          billAmount: "450.00",
          billReference: "INV-1001",
        }),
      })
    );
    expect(dupRef.status).toBe(409);

    const rejectedRows = await ctx.db
      .select()
      .from(stampEvents)
      .where(eq(stampEvents.rejected, true));
    expect(rejectedRows.length).toBeGreaterThanOrEqual(2);

    await ctx.db
      .update(settings)
      .set({ requireBillReference: false })
      .where(eq(settings.businessId, ctx.businessId));
  });

  it("50 parallel stamp attempts from 5 distinct cashiers yield exactly 1 stamp", async () => {
    const { customer } = await registerCustomer(
      {
        name: "Rush Hour Guest",
        phoneRaw: "9810055667",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "ip-5",
      },
      ctx.db
    );

    const results = await Promise.allSettled(
      Array.from({ length: 50 }, (_, i) =>
        cashierStampPost(
          reqWithCookie(
            "http://localhost:3000/api/cashier/stamp",
            cashierCookies[i % 5]!,
            {
              method: "POST",
              body: JSON.stringify({
                customerId: customer.id,
                idempotencyKey: `rush-${i}-${crypto.randomUUID()}`,
                billAmount: "450.00",
              }),
            }
          )
        )
      )
    );

    const okCount = results.filter(
      (r) => r.status === "fulfilled" && r.value.status === 200
    ).length;
    expect(okCount).toBe(1);
  });

  it("CAS-14: 20 parallel redemption Give calls fulfill exactly once and reset card to 0", async () => {
    const { customer } = await registerCustomer(
      {
        name: "Redeem Race Guest",
        phoneRaw: "9810066778",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "ip-6",
      },
      ctx.db
    );

    await adjustStamps(
      {
        businessId: ctx.businessId,
        customerId: customer.id,
        adminId: cashierIds[0]!,
        delta: 12,
        reason: "Test setup 12/12",
      },
      ctx.db
    );

    const activeItems = await ctx.db
      .select({ id: rewardItems.id })
      .from(rewardItems)
      .where(eq(rewardItems.businessId, ctx.businessId))
      .limit(3);
    const pending = await createPendingRedemption(
      {
        businessId: ctx.businessId,
        customerId: customer.id,
        rewardItemIds: activeItems.map((i) => i.id),
      },
      ctx.db
    );

    const calls = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        cashierFulfillPost(
          reqWithCookie(
            `http://localhost:3000/api/cashier/redemptions/${pending.redemption.redeemCode}/fulfill`,
            cashierCookies[i % 5]!,
            { method: "POST", body: JSON.stringify({}) }
          ),
          { params: Promise.resolve({ code: pending.redemption.redeemCode }) }
        )
      )
    );
    const okCount = calls.filter(
      (r) => r.status === "fulfilled" && r.value.status === 200
    ).length;
    expect(okCount).toBe(1);
  });

  it("Undo window 0 vs 10 and immediate rejection of deactivated cashier session", async () => {
    const { customer } = await registerCustomer(
      {
        name: "Undo Guest",
        phoneRaw: "9810077889",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "ip-7",
      },
      ctx.db
    );

    const stamped = await cashierStampPost(
      reqWithCookie("http://localhost:3000/api/cashier/stamp", cashierCookies[1]!, {
        method: "POST",
        body: JSON.stringify({
          customerId: customer.id,
          idempotencyKey: `undo-${crypto.randomUUID()}`,
          billAmount: "400.00",
        }),
      })
    );
    expect(stamped.status).toBe(200);
    const stampedJson = (await stamped.json()) as { event: { id: string } };

    // Default window = 0 -> canVoid false, POST /void refused
    const recent0 = await cashierRecentGet(
      reqWithCookie("http://localhost:3000/api/cashier/recent", cashierCookies[1]!)
    );
    const recent0Json = (await recent0.json()) as {
      recentStamps: Array<{ id: string; canVoid: boolean }>;
    };
    expect(recent0Json.recentStamps.find((s) => s.id === stampedJson.event.id)?.canVoid).toBe(
      false
    );
    const voidBlocked = await cashierVoidPost(
      reqWithCookie("http://localhost:3000/api/cashier/void", cashierCookies[1]!, {
        method: "POST",
        body: JSON.stringify({
          stampEventId: stampedJson.event.id,
          reason: "Mistake test",
        }),
      })
    );
    expect(voidBlocked.status).toBeGreaterThanOrEqual(400);

    // Window = 10 -> canVoid true, POST /void succeeds
    await ctx.db
      .update(settings)
      .set({ cashierUndoWindowMinutes: 10 })
      .where(eq(settings.businessId, ctx.businessId));
    const recent10 = await cashierRecentGet(
      reqWithCookie("http://localhost:3000/api/cashier/recent", cashierCookies[1]!)
    );
    const recent10Json = (await recent10.json()) as {
      recentStamps: Array<{ id: string; canVoid: boolean }>;
    };
    expect(recent10Json.recentStamps.find((s) => s.id === stampedJson.event.id)?.canVoid).toBe(
      true
    );
    const voidOk = await cashierVoidPost(
      reqWithCookie("http://localhost:3000/api/cashier/void", cashierCookies[1]!, {
        method: "POST",
        body: JSON.stringify({
          stampEventId: stampedJson.event.id,
          reason: "Mistake corrected",
        }),
      })
    );
    expect(voidOk.status).toBe(200);

    // Deactivate cashier -> session rejected immediately with 401 everywhere
    await ctx.db
      .update(usersCashier)
      .set({ isActive: false })
      .where(eq(usersCashier.id, cashierIds[1]!));
    const deadSess = await cashierRecentGet(
      reqWithCookie("http://localhost:3000/api/cashier/recent", cashierCookies[1]!)
    );
    expect(deadSess.status).toBe(401);

    // Reset setting
    await ctx.db
      .update(settings)
      .set({ cashierUndoWindowMinutes: 0 })
      .where(eq(settings.businessId, ctx.businessId));
  });
});
