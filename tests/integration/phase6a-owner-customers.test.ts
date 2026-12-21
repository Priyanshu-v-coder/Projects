import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  GET as adminCustomersGet,
  POST as adminCustomersPost,
} from "@/app/api/admin/customers/route";
import {
  createRoleSession,
  ROLE_COOKIE_NAMES,
  ROLE_CSRF_COOKIE_NAMES,
} from "@/server/auth/session";
import {
  auditLog,
  cardCycles,
  customers,
  stampEvents,
  usersAdmin,
  usersCashier,
} from "@/server/db/schema";
import { registerCustomer } from "@/server/services/customer-service";
import { createTestDb, type TestDbContext } from "../helpers/test-db";

let ctx: TestDbContext;
let adminAuth: { cookie: string; csrf: string };
let cashierAuth: { cookie: string; csrf: string };
let customerAuth: { cookie: string; csrf: string };

function makeReq(
  url: string,
  auth: { cookie: string; csrf: string } | null,
  init?: RequestInit
) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth) {
    headers.cookie = auth.cookie;
    headers["x-csrf-token"] = auth.csrf;
  }
  return new Request(url, { ...init, headers: { ...headers, ...(init?.headers ?? {}) } });
}

describe("Phase 6a: Owner Console, Customers (OWN-16..28) & Stamp Management (OWN-29..37)", () => {
  beforeAll(async () => {
    ctx = await createTestDb({ includeDemo: true });
    const [adm] = await ctx.db.select().from(usersAdmin).limit(1);
    const [cash] = await ctx.db.select().from(usersCashier).limit(1);
    const { customer } = await registerCustomer(
      {
        name: "Auth Guest",
        phoneRaw: "9820001111",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "6a-auth",
      },
      ctx.db
    );

    const sa = await createRoleSession(
      { businessId: ctx.businessId, role: "admin", userId: adm!.id, ipHash: "6a-a" },
      ctx.db
    );
    const sc = await createRoleSession(
      { businessId: ctx.businessId, role: "cashier", userId: cash!.id, ipHash: "6a-c" },
      ctx.db
    );
    const su = await createRoleSession(
      { businessId: ctx.businessId, role: "customer", userId: customer.id, ipHash: "6a-u" },
      ctx.db
    );

    adminAuth = {
      cookie: `${ROLE_COOKIE_NAMES.admin}=${sa.rawToken}; ${ROLE_CSRF_COOKIE_NAMES.admin}=${sa.rawCsrfToken}`,
      csrf: sa.rawCsrfToken,
    };
    cashierAuth = {
      cookie: `${ROLE_COOKIE_NAMES.cashier}=${sc.rawToken}; ${ROLE_CSRF_COOKIE_NAMES.cashier}=${sc.rawCsrfToken}`,
      csrf: sc.rawCsrfToken,
    };
    customerAuth = {
      cookie: `${ROLE_COOKIE_NAMES.customer}=${su.rawToken}; ${ROLE_CSRF_COOKIE_NAMES.customer}=${su.rawCsrfToken}`,
      csrf: su.rawCsrfToken,
    };
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it("BR-18: rejects anonymous, customer, and cashier from /api/admin/customers with 401", async () => {
    for (const auth of [null, customerAuth, cashierAuth]) {
      const res = await adminCustomersGet(
        makeReq("http://localhost:3000/api/admin/customers", auth)
      );
      expect(res.status).toBe(401);
    }
    const ok = await adminCustomersGet(
      makeReq("http://localhost:3000/api/admin/customers", adminAuth)
    );
    expect(ok.status).toBe(200);
  });

  it("OWN-16..28: paginated search, full profile, notes, export, archive expired, issue new card, anonymize — all audited", async () => {
    const createRes = await adminCustomersPost(
      makeReq("http://localhost:3000/api/admin/customers", adminAuth, {
        method: "POST",
        body: JSON.stringify({
          action: "create",
          name: "Priya Owner Flow",
          phone: "9820012345",
          pin: "654321",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const { customer } = (await createRes.json()) as { customer: { id: string } };

    // Search by last digits
    const listRes = await adminCustomersGet(
      makeReq(
        "http://localhost:3000/api/admin/customers?q=12345&page=1&pageSize=10",
        adminAuth
      )
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      customers: Array<{ id: string }>;
      pagination: { total: number; page: number };
    };
    expect(listJson.customers.some((c) => c.id === customer.id)).toBe(true);
    expect(listJson.pagination.page).toBe(1);

    // Update notes
    const noteRes = await adminCustomersPost(
      makeReq("http://localhost:3000/api/admin/customers", adminAuth, {
        method: "POST",
        body: JSON.stringify({
          action: "update_notes",
          customerId: customer.id,
          notes: "VIP regular at Table 2",
        }),
      })
    );
    expect(noteRes.status).toBe(200);

    // Profile includes cycles, history, redemptions & notes
    const profRes = await adminCustomersGet(
      makeReq(
        `http://localhost:3000/api/admin/customers?id=${customer.id}`,
        adminAuth
      )
    );
    expect(profRes.status).toBe(200);
    const profJson = (await profRes.json()) as {
      customer: { notes: string };
      cycles: unknown[];
      history: unknown[];
      redemptions: unknown[];
    };
    expect(profJson.customer.notes).toBe("VIP regular at Table 2");
    expect(profJson.cycles.length).toBeGreaterThanOrEqual(1);

    // Export one customer
    const expRes = await adminCustomersPost(
      makeReq("http://localhost:3000/api/admin/customers", adminAuth, {
        method: "POST",
        body: JSON.stringify({ action: "export_customer", customerId: customer.id }),
      })
    );
    expect(expRes.status).toBe(200);

    // Expire -> archive -> issue new card
    await ctx.db
      .update(cardCycles)
      .set({ status: "expired" })
      .where(eq(cardCycles.customerId, customer.id));
    const archRes = await adminCustomersPost(
      makeReq("http://localhost:3000/api/admin/customers", adminAuth, {
        method: "POST",
        body: JSON.stringify({ action: "archive_expired", customerId: customer.id }),
      })
    );
    expect(archRes.status).toBe(200);
    const newCardRes = await adminCustomersPost(
      makeReq("http://localhost:3000/api/admin/customers", adminAuth, {
        method: "POST",
        body: JSON.stringify({ action: "issue_new_card", customerId: customer.id }),
      })
    );
    expect(newCardRes.status).toBe(200);

    // Anonymize PII
    const anonRes = await adminCustomersPost(
      makeReq("http://localhost:3000/api/admin/customers", adminAuth, {
        method: "POST",
        body: JSON.stringify({ action: "anonymize", customerId: customer.id }),
      })
    );
    expect(anonRes.status).toBe(200);
    const [anonRow] = await ctx.db
      .select()
      .from(customers)
      .where(eq(customers.id, customer.id))
      .limit(1);
    expect(anonRow?.name).toBe("Anonymized Member");
    expect(anonRow?.status).toBe("deleted");

    // Verify audit entries exist
    const audits = await ctx.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, customer.id));
    const actions = new Set(audits.map((a) => a.action));
    expect(actions.has("admin.customer_created")).toBe(true);
    expect(actions.has("admin.customer_notes_updated")).toBe(true);
    expect(actions.has("admin.customer_exported")).toBe(true);
    expect(actions.has("admin.expired_card_archived")).toBe(true);
    expect(actions.has("admin.new_card_issued")).toBe(true);
    expect(actions.has("admin.customer_anonymized")).toBe(true);
  });

  it("OWN-29..37: set_balance rejects blank reason & >max, records previous->new, and 20 parallel adjustments reconcile cleanly", async () => {
    const { customer } = await registerCustomer(
      {
        name: "Adjust Race Guest",
        phoneRaw: "9820099887",
        pin: "123456",
        acceptedTerms: true,
        ipHash: "6a-adj",
      },
      ctx.db
    );

    // Blank reason rejected
    const blankRes = await adminCustomersPost(
      makeReq("http://localhost:3000/api/admin/customers", adminAuth, {
        method: "POST",
        body: JSON.stringify({
          action: "set_balance",
          customerId: customer.id,
          targetBalance: 5,
          reason: "   ",
        }),
      })
    );
    expect(blankRes.status).toBe(400);

    // Exceeding stamps_required rejected
    const overRes = await adminCustomersPost(
      makeReq("http://localhost:3000/api/admin/customers", adminAuth, {
        method: "POST",
        body: JSON.stringify({
          action: "set_balance",
          customerId: customer.id,
          targetBalance: 15,
          reason: "Too high test",
        }),
      })
    );
    expect(overRes.status).toBe(400);

    // Valid set_balance 0 -> 4
    const setRes = await adminCustomersPost(
      makeReq("http://localhost:3000/api/admin/customers", adminAuth, {
        method: "POST",
        body: JSON.stringify({
          action: "set_balance",
          customerId: customer.id,
          targetBalance: 4,
          reason: "Migrated paper card stamps",
        }),
      })
    );
    expect(setRes.status).toBe(200);
    const setJson = (await setRes.json()) as { previousBalance: number; newBalance: number };
    expect(setJson.previousBalance).toBe(0);
    expect(setJson.newBalance).toBe(4);

    // 20 parallel +1 adjustments -> capped cleanly at 12, ledger reconciles
    await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        adminCustomersPost(
          makeReq("http://localhost:3000/api/admin/customers", adminAuth, {
            method: "POST",
            body: JSON.stringify({
              action: "adjust_stamps",
              customerId: customer.id,
              delta: 1,
              reason: `Parallel adjust ${i + 1}`,
            }),
          })
        )
      )
    );

    const [cycle] = await ctx.db
      .select()
      .from(cardCycles)
      .where(
        and(eq(cardCycles.customerId, customer.id), eq(cardCycles.businessId, ctx.businessId))
      )
      .limit(1);
    expect(cycle!.stampsCount).toBeLessThanOrEqual(12);
    expect(cycle!.stampsCount).toBeGreaterThanOrEqual(4);

    const events = await ctx.db
      .select()
      .from(stampEvents)
      .where(eq(stampEvents.customerId, customer.id));
    expect(events.every((e) => e.reason && e.reason.length >= 3)).toBe(true);

    const ledgerSum = events.reduce(
      (sum, e) => sum + (e.rejected || e.voided ? 0 : e.delta),
      0
    );
    expect(ledgerSum).toBe(cycle!.stampsCount);
  });
});
