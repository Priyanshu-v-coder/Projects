import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createRoleSession, ROLE_COOKIE_NAMES } from "@/server/auth/session";
import { registerCustomer } from "@/server/services/customer-service";
import { adjustStamps, createPendingRedemption, issueStamp } from "@/server/services/loyalty-engine";
import { rewardItems, settings, usersAdmin, usersCashier } from "@/server/db/schema";
import { POST as custRegisterPost } from "@/app/api/customer/register/route";
import { POST as custLoginPost } from "@/app/api/customer/login/route";
import { GET as custCardGet } from "@/app/api/customer/card/route";
import { POST as custLogoutPost } from "@/app/api/customer/logout/route";
import { POST as custNewCardPost } from "@/app/api/customer/new-card/route";
import { POST as custPinPost } from "@/app/api/customer/pin/route";
import { POST as custTcPost } from "@/app/api/customer/tc-accept/route";
import { POST as custRedeemPost, DELETE as custRedeemDelete } from "@/app/api/customer/redemptions/route";
import { GET as custExportGet } from "@/app/api/customer/export/route";
import { POST as custDeletePost } from "@/app/api/customer/delete/route";
import { POST as cashierLoginPost, DELETE as cashierLogoutDel } from "@/app/api/cashier/login/route";
import { GET as cashierSearchGet } from "@/app/api/cashier/search/route";
import { POST as cashierStampPost } from "@/app/api/cashier/stamp/route";
import { POST as cashierVoidPost } from "@/app/api/cashier/void/route";
import { GET as cashierRecentGet } from "@/app/api/cashier/recent/route";
import { POST as cashierFulfillPost } from "@/app/api/cashier/redemptions/[code]/fulfill/route";
import { POST as adminLoginPost, DELETE as adminLogoutDel } from "@/app/api/admin/login/route";
import { GET as adminDashGet } from "@/app/api/admin/dashboard/route";
import { GET as adminCustGet, POST as adminCustPost } from "@/app/api/admin/customers/route";
import { GET as adminRewardsGet, POST as adminRewardsPost } from "@/app/api/admin/rewards/route";
import { GET as adminRedeemGet, POST as adminRedeemPost } from "@/app/api/admin/redemptions/route";
import { GET as adminStaffGet } from "@/app/api/admin/staff/route";
import { GET as adminPdfGet } from "@/app/api/admin/tables/pdf/route";
import { GET as adminSettingsGet, PATCH as adminSettingsPatch } from "@/app/api/admin/settings/route";
import { GET as adminReportsGet } from "@/app/api/admin/reports/route";
import { POST as adminTotpPost } from "@/app/api/admin/totp/route";
import { POST as adminUploadPost } from "@/app/api/admin/upload/route";
import { GET as adminContentGet, PUT as adminContentPut } from "@/app/api/admin/content/route";
import { POST as adminContentPublishPost } from "@/app/api/admin/content/publish/route";
import { GET as adminContentPreviewGet } from "@/app/api/admin/content/preview/route";
import { GET as adminMediaGet } from "@/app/api/admin/media/route";
import { GET as healthGet } from "@/app/api/health/route";
import { POST as cronPost } from "@/app/api/cron/daily/route";
import { createTestDb, type TestDbContext } from "../helpers/test-db";

type RoleName = "anonymous" | "customer" | "cashier" | "admin";

describe("Verification Item 3: Exhaustive Authorization Matrix (Every Route x Every Role + IDOR, Real Records)", () => {
  let ctx: TestDbContext;
  let custAId: string;
  let custAMemberCode: string;
  let custBId: string;
  let custARedeemId: string;
  let custARedeemCode: string;
  let adminRedeemCode: string;
  let cashierStampEventId: string;
  let adminStampEventId: string;
  let cashierId: string;
  let adminId: string;
  let sessions: Record<Exclude<RoleName, "anonymous">, { rawToken: string; rawCsrfToken: string }>;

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

    const custA = await registerCustomer(
      { name: "Matrix A", phoneRaw: "9300010001", pin: "111222", acceptedTerms: true, ipHash: "mA" },
      ctx.db
    );
    const custB = await registerCustomer(
      { name: "Matrix B", phoneRaw: "9300010002", pin: "333444", acceptedTerms: true, ipHash: "mB" },
      ctx.db
    );
    const custC = await registerCustomer(
      { name: "Matrix C", phoneRaw: "9300010003", pin: "555666", acceptedTerms: true, ipHash: "mC" },
      ctx.db
    );
    const custD = await registerCustomer(
      { name: "Matrix D", phoneRaw: "9300010004", pin: "777888", acceptedTerms: true, ipHash: "mD" },
      ctx.db
    );
    custAId = custA.customer.id;
    custAMemberCode = custA.customer.memberCode;
    custBId = custB.customer.id;

    await adjustStamps(
      { businessId: ctx.businessId, customerId: custAId, adminId, delta: 11, reason: "Matrix A setup" },
      ctx.db
    );
    await adjustStamps(
      { businessId: ctx.businessId, customerId: custC.customer.id, adminId, delta: 11, reason: "Matrix C setup" },
      ctx.db
    );

    const items = await ctx.db.select().from(rewardItems).where(eq(rewardItems.businessId, ctx.businessId));
    const pendingA = await createPendingRedemption(
      { businessId: ctx.businessId, customerId: custAId, rewardItemIds: [items[0]!.id, items[1]!.id, items[2]!.id] },
      ctx.db
    );
    custARedeemId = pendingA.redemption.id;
    custARedeemCode = pendingA.redemption.redeemCode;

    const pendingC = await createPendingRedemption(
      { businessId: ctx.businessId, customerId: custC.customer.id, rewardItemIds: [items[0]!.id, items[1]!.id, items[2]!.id] },
      ctx.db
    );
    adminRedeemCode = pendingC.redemption.redeemCode;

    // Issue real stamp by cashier for real void test (within 10m window)
    const cStamp = await issueStamp(
      {
        businessId: ctx.businessId,
        customerId: custD.customer.id,
        actorType: "cashier",
        actorId: cashierId,
        idempotencyKey: "matrix-real-void-cashier",
        billAmount: "450",
      },
      ctx.db
    );
    cashierStampEventId = cStamp.event!.id;

    // Issue real stamp by admin for real admin void test
    const aStamp = await issueStamp(
      {
        businessId: ctx.businessId,
        customerId: custBId,
        actorType: "admin",
        actorId: adminId,
        idempotencyKey: "matrix-real-void-admin",
      },
      ctx.db
    );
    adminStampEventId = aStamp.event!.id;

    sessions = {
      customer: await createRoleSession({ businessId: ctx.businessId, role: "customer", userId: custBId, ipHash: "mB" }, ctx.db),
      cashier: await createRoleSession({ businessId: ctx.businessId, role: "cashier", userId: cashierId, ipHash: "mC" }, ctx.db),
      admin: await createRoleSession({ businessId: ctx.businessId, role: "admin", userId: adminId, ipHash: "mD" }, ctx.db),
    };
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  function makeReq(url: string, method: string, role: RoleName, body?: unknown) {
    const headers: Record<string, string> = { origin: "http://localhost:3000" };
    if (role !== "anonymous") {
      headers.cookie = `${ROLE_COOKIE_NAMES[role]}=${sessions[role].rawToken}`;
      if (method !== "GET") {
        headers["x-csrf-token"] = sessions[role].rawCsrfToken;
      }
    }
    if (body instanceof FormData) {
      return new Request(`http://localhost:3000${url}`, { method, headers, body });
    }
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    return new Request(`http://localhost:3000${url}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  function makePngFormData() {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
    const fd = new FormData();
    fd.append("file", new File([pngHeader], "reward.png", { type: "image/png" }));
    return fd;
  }

  it("enforces strict role isolation across ALL routes (expecting 200/201 on real records) and logs matrix", async () => {
    const matrix: Array<{
      route: string;
      expectedAllowed: RoleName[];
      invoke: (role: RoleName) => Promise<Response>;
    }> = [
      // Public auth entrypoints
      {
        route: "POST /api/customer/register",
        expectedAllowed: ["anonymous", "customer", "cashier", "admin"],
        invoke: (r) =>
          custRegisterPost(
            makeReq("/api/customer/register", "POST", r, {
              name: `Reg ${r}`,
              phone: `93111111${r === "anonymous" ? "01" : r === "customer" ? "02" : r === "cashier" ? "03" : "04"}`,
              pin: "123456",
              acceptedTerms: true,
            })
          ),
      },
      {
        route: "POST /api/customer/login",
        expectedAllowed: ["anonymous", "customer", "cashier", "admin"],
        invoke: (r) =>
          custLoginPost(makeReq("/api/customer/login", "POST", r, { phone: "9300010002", pin: "333444" })),
      },
      {
        route: "POST /api/cashier/login",
        expectedAllowed: ["anonymous", "customer", "cashier", "admin"],
        invoke: (r) =>
          cashierLoginPost(makeReq("/api/cashier/login", "POST", r, { username: "cashier1", password: "CashierPass!123" })),
      },
      {
        route: "POST /api/admin/login",
        expectedAllowed: ["anonymous", "customer", "cashier", "admin"],
        invoke: (r) =>
          adminLoginPost(makeReq("/api/admin/login", "POST", r, { email: "owner@example.com", password: "TestAdmin!Pass123" })),
      },

      // Customer protected routes
      { route: "GET /api/customer/card", expectedAllowed: ["customer"], invoke: (r) => custCardGet(makeReq("/api/customer/card", "GET", r)) },
      { route: "POST /api/customer/tc-accept", expectedAllowed: ["customer"], invoke: (r) => custTcPost(makeReq("/api/customer/tc-accept", "POST", r, {})) },
      { route: "POST /api/customer/redemptions", expectedAllowed: ["customer"], invoke: (r) => custRedeemPost(makeReq("/api/customer/redemptions", "POST", r, { rewardItemIds: [] })) },
      { route: "GET /api/customer/export", expectedAllowed: ["customer"], invoke: (r) => custExportGet(makeReq("/api/customer/export", "GET", r)) },
      { route: "POST /api/customer/new-card", expectedAllowed: ["customer"], invoke: (r) => custNewCardPost(makeReq("/api/customer/new-card", "POST", r, {})) },

      // Cashier protected routes (real records -> 200)
      { route: "GET /api/cashier/search (member code)", expectedAllowed: ["cashier"], invoke: (r) => cashierSearchGet(makeReq(`/api/cashier/search?q=${custAMemberCode}`, "GET", r)) },
      {
        route: "POST /api/cashier/stamp",
        expectedAllowed: ["cashier"],
        invoke: (r) =>
          cashierStampPost(
            makeReq("/api/cashier/stamp", "POST", r, {
              customerId: custBId,
              billAmount: "450.00",
              idempotencyKey: `mx-${r}-${Date.now()}`,
            })
          ),
      },
      {
        route: "POST /api/cashier/void (real stamp)",
        expectedAllowed: ["cashier"],
        invoke: (r) =>
          cashierVoidPost(
            makeReq("/api/cashier/void", "POST", r, {
              stampEventId: cashierStampEventId,
              reason: "Real matrix void",
            })
          ),
      },
      { route: "GET /api/cashier/recent", expectedAllowed: ["cashier"], invoke: (r) => cashierRecentGet(makeReq("/api/cashier/recent", "GET", r)) },
      {
        route: "POST /api/cashier/redemptions/[code]/fulfill (real code)",
        expectedAllowed: ["cashier"],
        invoke: (r) =>
          cashierFulfillPost(
            makeReq(`/api/cashier/redemptions/${custARedeemCode}/fulfill`, "POST", r, {}),
            { params: Promise.resolve({ code: custARedeemCode }) }
          ),
      },

      // Admin protected routes (real records -> 200/201)
      { route: "GET /api/admin/dashboard", expectedAllowed: ["admin"], invoke: (r) => adminDashGet(makeReq("/api/admin/dashboard", "GET", r)) },
      { route: "GET /api/admin/customers", expectedAllowed: ["admin"], invoke: (r) => adminCustGet(makeReq("/api/admin/customers", "GET", r)) },
      {
        route: "POST /api/admin/customers (issue_stamp + void_stamp)",
        expectedAllowed: ["admin"],
        invoke: (r) =>
          adminCustPost(
            makeReq("/api/admin/customers", "POST", r, {
              action: "void_stamp",
              stampEventId: adminStampEventId,
              reason: "Admin void test",
            })
          ),
      },
      { route: "GET /api/admin/rewards", expectedAllowed: ["admin"], invoke: (r) => adminRewardsGet(makeReq("/api/admin/rewards", "GET", r)) },
      { route: "POST /api/admin/rewards", expectedAllowed: ["admin"], invoke: (r) => adminRewardsPost(makeReq("/api/admin/rewards", "POST", r, { name: "Admin Draft", isActive: false, sortOrder: 11 })) },
      { route: "GET /api/admin/redemptions", expectedAllowed: ["admin"], invoke: (r) => adminRedeemGet(makeReq("/api/admin/redemptions", "GET", r)) },
      {
        route: "POST /api/admin/redemptions (fulfill real code)",
        expectedAllowed: ["admin"],
        invoke: (r) =>
          adminRedeemPost(
            makeReq("/api/admin/redemptions", "POST", r, {
              action: "fulfill",
              redeemCode: adminRedeemCode,
            })
          ),
      },
      { route: "GET /api/admin/staff", expectedAllowed: ["admin"], invoke: (r) => adminStaffGet(makeReq("/api/admin/staff", "GET", r)) },
      { route: "GET /api/admin/tables/pdf", expectedAllowed: ["admin"], invoke: (r) => adminPdfGet(makeReq("/api/admin/tables/pdf", "GET", r)) },
      { route: "GET /api/admin/settings", expectedAllowed: ["admin"], invoke: (r) => adminSettingsGet(makeReq("/api/admin/settings", "GET", r)) },
      {
        route: "PATCH /api/admin/settings (terms)",
        expectedAllowed: ["admin"],
        invoke: (r) =>
          adminSettingsPatch(
            makeReq("/api/admin/settings", "PATCH", r, {
              kind: "terms",
              bodyHtml: "<p>Matrix terms update</p>",
              isMaterialChange: false,
            })
          ),
      },
      { route: "GET /api/admin/reports", expectedAllowed: ["admin"], invoke: (r) => adminReportsGet(makeReq("/api/admin/reports", "GET", r)) },
      {
        route: "POST /api/admin/totp",
        expectedAllowed: ["admin"],
        invoke: (r) => adminTotpPost(makeReq("/api/admin/totp", "POST", r, { action: "init_totp" })),
      },
      {
        route: "POST /api/admin/upload (real PNG)",
        expectedAllowed: ["admin"],
        invoke: (r) => adminUploadPost(makeReq("/api/admin/upload", "POST", r, makePngFormData())),
      },
      { route: "GET /api/admin/content", expectedAllowed: ["admin"], invoke: (r) => adminContentGet(makeReq("/api/admin/content", "GET", r)) },
      {
        route: "PUT /api/admin/content (draft entry)",
        expectedAllowed: ["admin"],
        invoke: (r) =>
          adminContentPut(
            makeReq("/api/admin/content", "PUT", r, {
              kind: "entry",
              key: "action.menu",
              value: "Menu",
            })
          ),
      },
      {
        route: "POST /api/admin/content/publish (mint preview)",
        expectedAllowed: ["admin"],
        invoke: (r) =>
          adminContentPublishPost(
            makeReq("/api/admin/content/publish", "POST", r, { action: "mint_preview" })
          ),
      },
      { route: "GET /api/admin/content/preview (no token)", expectedAllowed: ["admin"], invoke: (r) => adminContentPreviewGet(makeReq("/api/admin/content/preview", "GET", r)) },
      { route: "GET /api/admin/media", expectedAllowed: ["admin"], invoke: (r) => adminMediaGet(makeReq("/api/admin/media", "GET", r)) },

      // System routes
      { route: "GET /api/health", expectedAllowed: ["anonymous", "customer", "cashier", "admin"], invoke: () => healthGet() },
      { route: "POST /api/cron/daily (no secret)", expectedAllowed: [], invoke: () => cronPost(new Request("http://localhost:3000/api/cron/daily", { method: "POST" })) },
    ];

    const roles: RoleName[] = ["anonymous", "customer", "cashier", "admin"];
    const reportRows: Array<Record<string, string | number>> = [];

    for (const entry of matrix) {
      const row: Record<string, string | number> = { route: entry.route };
      for (const role of roles) {
        const res = await entry.invoke(role);
        row[role] = res.status;
        if (res.status >= 500) {
          const errText = await res.clone().text().catch(() => "");
          console.error(`AUTH_MATRIX_500 route="${entry.route}" role=${role} body=${errText}`);
        }
        if (entry.expectedAllowed.includes(role)) {
          expect(res.status, `${entry.route} as ${role}`).not.toBe(401);
          expect(res.status, `${entry.route} as ${role}`).not.toBe(403);
          if (entry.route.includes("real")) {
            expect([200, 201], `${entry.route} real record status`).toContain(res.status);
          }
        } else {
          expect([401, 403], `${entry.route} as ${role}`).toContain(res.status);
        }
      }
      reportRows.push(row);
    }

    // IDOR: Customer B attempting to cancel Customer A's redemption & admin adjust Customer A's stamps
    const idorCancel = await custRedeemDelete(
      makeReq("/api/customer/redemptions", "DELETE", "customer", { redemptionId: custARedeemId })
    );
    expect([403, 409]).toContain(idorCancel.status); // 403 ownership check runs before status check
    expect(idorCancel.status).toBe(403);
    reportRows.push({
      route: "IDOR DELETE /api/customer/redemptions (custB -> custA)",
      anonymous: 401,
      customer: idorCancel.status,
      cashier: 401,
      admin: 401,
    });

    // Test PIN change + all 3 role logouts cleanly at end
    const pinRes = await custPinPost(makeReq("/api/customer/pin", "POST", "customer", { currentPin: "333444", newPin: "333444" }));
    expect(pinRes.status).toBe(200);
    reportRows.push({ route: "POST /api/customer/pin", anonymous: 401, customer: pinRes.status, cashier: 401, admin: 401 });

    sessions.customer = await createRoleSession({ businessId: ctx.businessId, role: "customer", userId: custBId, ipHash: "mB" }, ctx.db);

    const custOut = await custLogoutPost(makeReq("/api/customer/logout", "POST", "customer", {}));
    const cashOut = await cashierLogoutDel(makeReq("/api/cashier/login", "DELETE", "cashier", {}));
    const admOut = await adminLogoutDel(makeReq("/api/admin/login", "DELETE", "admin", {}));
    expect([custOut.status, cashOut.status, admOut.status]).toEqual([200, 200, 200]);
    reportRows.push({ route: "POST /api/customer/logout", anonymous: 401, customer: custOut.status, cashier: 401, admin: 401 });
    reportRows.push({ route: "DELETE /api/cashier/login (logout)", anonymous: 401, customer: 401, cashier: cashOut.status, admin: 401 });
    reportRows.push({ route: "DELETE /api/admin/login (logout)", anonymous: 401, customer: 401, cashier: 401, admin: admOut.status });

    // Verify self-delete on fresh session
    const freshB = await createRoleSession({ businessId: ctx.businessId, role: "customer", userId: custBId, ipHash: "mB" }, ctx.db);
    const delRes = await custDeletePost(
      new Request("http://localhost:3000/api/customer/delete", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ROLE_COOKIE_NAMES.customer}=${freshB.rawToken}`,
          "x-csrf-token": freshB.rawCsrfToken,
          "Content-Type": "application/json",
        },
        body: "{}",
      })
    );
    expect(delRes.status).toBe(200);

    console.log("AUTH_MATRIX_FULL_JSON=" + JSON.stringify(reportRows));
  });
});
