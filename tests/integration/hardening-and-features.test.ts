import http from "http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as Sentry from "@sentry/nextjs";
import { resetEnvCacheForTest } from "@/server/config/env";
import { createRoleSession, ROLE_COOKIE_NAMES } from "@/server/auth/session";
import { checkRateLimit } from "@/server/auth/rate-limit";
import { generateTotpCode } from "@/server/auth/totp";
import { scrubSentryEvent } from "@/server/monitoring/sentry";
import {
  acceptTermsUpdate,
  getCustomerCardView,
  registerCustomer,
} from "@/server/services/customer-service";
import {
  adjustStamps,
  createPendingRedemption,
  issueStamp,
  runDailyExpiryAndReconcile,
} from "@/server/services/loyalty-engine";
import { S3StorageAdapter } from "@/server/services/storage";
import {
  cardCycles,
  customers,
  rewardItems,
  settings,
  stampEvents,
  usersAdmin,
  usersCashier,
} from "@/server/db/schema";
import { GET as adminCustGet, POST as adminCustPost } from "@/app/api/admin/customers/route";
import { PATCH as adminSettingsPatch } from "@/app/api/admin/settings/route";
import { POST as adminTotpPost } from "@/app/api/admin/totp/route";
import { createTestDb, type TestDbContext } from "../helpers/test-db";

describe("Verification Items 4, 5, 6, 7, 8 & 10", () => {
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
    const [adm] = await ctx.db.select().from(usersAdmin).limit(1);
    cashierId = cashier!.id;
    adminId = adm!.id;
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it("Item 4: confirms default 2-month expiry AND 30-day claim window at 12/12", async () => {
    const [cfg] = await ctx.db.select().from(settings).limit(1);
    expect(cfg?.expiryMonths).toBe(2);
    expect(cfg?.claimWindowDays).toBe(30);

    const t0 = new Date("2026-03-01T08:00:00.000Z");
    const reg = await registerCustomer(
      { name: "Claim Window User", phoneRaw: "9200010001", pin: "112233", acceptedTerms: true, ipHash: "cw" },
      ctx.db
    );
    await adjustStamps(
      { businessId: ctx.businessId, customerId: reg.customer.id, adminId, delta: 11, reason: "Fill to 12", now: t0 },
      ctx.db
    );
    const items = await ctx.db.select().from(rewardItems).where(eq(rewardItems.businessId, ctx.businessId));
    await createPendingRedemption(
      { businessId: ctx.businessId, customerId: reg.customer.id, rewardItemIds: [items[0]!.id, items[1]!.id, items[2]!.id], now: t0 },
      ctx.db
    );

    // At +29 days: still complete & claimable
    const day29 = new Date(t0.getTime() + 29 * 86400_000);
    const v29 = await getCustomerCardView(reg.customer.id, ctx.businessId, day29, ctx.db);
    expect(v29.cycle?.status).toBe("complete");
    expect(v29.pendingRedemption).not.toBeNull();

    // At +31 days: 30-day claim window expired -> cycle expired & history preserved
    const day31 = new Date(t0.getTime() + 31 * 86400_000);
    const v31 = await getCustomerCardView(reg.customer.id, ctx.businessId, day31, ctx.db);
    expect(v31.cycle).toBeNull();
    expect(v31.recentlyExpired).toBe(true);
  });

  it("Item 5: confirms shared Postgres rate_limits storage across independent callers", async () => {
    const key = `shared-rl-${Date.now()}`;
    const r1 = await checkRateLimit(key, 3, 120, ctx.db);
    const r2 = await checkRateLimit(key, 3, 120, ctx.db);
    const r3 = await checkRateLimit(key, 3, 120, ctx.db);
    const r4 = await checkRateLimit(key, 3, 120, ctx.db);
    expect([r1.allowed, r2.allowed, r3.allowed, r4.allowed]).toEqual([true, true, true, false]);
  });

  it("Item 6: verifies Terms re-acceptance, reconciliation mismatch detection, CSV import, merge & bulk void", async () => {
    const adminSess = await createRoleSession(
      { businessId: ctx.businessId, role: "admin", userId: adminId, ipHash: "i6" },
      ctx.db
    );

    // 6a. Publish material T&C v2 -> customer must re-accept
    const cust = await registerCustomer(
      { name: "TC User", phoneRaw: "9200010002", pin: "223344", acceptedTerms: true, ipHash: "tc" },
      ctx.db
    );
    const tcRes = await adminSettingsPatch(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ROLE_COOKIE_NAMES.admin}=${adminSess.rawToken}`,
          "x-csrf-token": adminSess.rawCsrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          kind: "terms",
          bodyHtml: "<p>Updated Terms v2 with material change.</p>",
          isMaterialChange: true,
        }),
      })
    );
    expect(tcRes.status).toBe(200);

    const viewBefore = await getCustomerCardView(cust.customer.id, ctx.businessId, new Date(), ctx.db);
    expect(viewBefore.requiresTermsReaccept).toBe(true);
    await acceptTermsUpdate(cust.customer.id, ctx.businessId, "tc", ctx.db);
    const viewAfter = await getCustomerCardView(cust.customer.id, ctx.businessId, new Date(), ctx.db);
    expect(viewAfter.requiresTermsReaccept).toBe(false);

    // 6b. CSV Import
    const csvRes = await adminCustPost(
      new Request("http://localhost:3000/api/admin/customers", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ROLE_COOKIE_NAMES.admin}=${adminSess.rawToken}`,
          "x-csrf-token": adminSess.rawCsrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "import_csv",
          rows: [
            { name: "CSV One", phone: "9200010011" },
            { name: "CSV Bad", phone: "123" },
          ],
        }),
      })
    );
    const csvJson = (await csvRes.json()) as { imported: number; skipped: number };
    expect(csvJson).toMatchObject({ imported: 1, skipped: 1 });

    // 6c. Duplicate Merge
    const dupA = await registerCustomer(
      { name: "Dup Source", phoneRaw: "9200010021", pin: "111222", acceptedTerms: true, ipHash: "d1" },
      ctx.db
    );
    const dupB = await registerCustomer(
      { name: "Dup Target", phoneRaw: "9200010022", pin: "111222", acceptedTerms: true, ipHash: "d2" },
      ctx.db
    );
    const mergeRes = await adminCustPost(
      new Request("http://localhost:3000/api/admin/customers", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ROLE_COOKIE_NAMES.admin}=${adminSess.rawToken}`,
          "x-csrf-token": adminSess.rawCsrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "merge",
          sourceId: dupA.customer.id,
          targetId: dupB.customer.id,
        }),
      })
    );
    expect(mergeRes.status).toBe(200);
    const [mergedTarget] = await ctx.db.select().from(cardCycles).where(eq(cardCycles.customerId, dupB.customer.id));
    expect(mergedTarget?.stampsCount).toBe(2);

    // 6d. Bulk Void fraudulent stamps
    const fraud1 = await registerCustomer(
      { name: "Fraud 1", phoneRaw: "9200010031", pin: "111222", acceptedTerms: true, ipHash: "f1" },
      ctx.db
    );
    const fraud2 = await registerCustomer(
      { name: "Fraud 2", phoneRaw: "9200010032", pin: "111222", acceptedTerms: true, ipHash: "f2" },
      ctx.db
    );
    const s1 = await issueStamp(
      { businessId: ctx.businessId, customerId: fraud1.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "fr-1", billAmount: "450" },
      ctx.db
    );
    const s2 = await issueStamp(
      { businessId: ctx.businessId, customerId: fraud2.customer.id, actorType: "cashier", actorId: cashierId, idempotencyKey: "fr-2", billAmount: "450" },
      ctx.db
    );
    const bulkRes = await adminCustPost(
      new Request("http://localhost:3000/api/admin/customers", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${ROLE_COOKIE_NAMES.admin}=${adminSess.rawToken}`,
          "x-csrf-token": adminSess.rawCsrfToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "bulk_void",
          stampEventIds: [s1.event!.id, s2.event!.id],
          reason: "Cashier self-stamp fraud",
        }),
      })
    );
    const bulkJson = (await bulkRes.json()) as { voidedCount: number };
    expect(bulkJson.voidedCount).toBe(2);

    // 6e. Ledger reconciliation detects forced mismatch and reports 0 after repair
    await ctx.db
      .update(cardCycles)
      .set({ stampsCount: 9 })
      .where(eq(cardCycles.customerId, fraud1.customer.id));
    const reconBad = await runDailyExpiryAndReconcile(new Date(), ctx.db);
    expect(reconBad.mismatches).toBe(1);
    await ctx.db
      .update(cardCycles)
      .set({ stampsCount: 1 })
      .where(eq(cardCycles.customerId, fraud1.customer.id));
    const reconClean = await runDailyExpiryAndReconcile(new Date(), ctx.db);
    expect(reconClean.mismatches).toBe(0);
    void stampEvents;
    void customers;
  });

  it("Item 7: signs and uploads object to S3-compatible endpoint (R2/Supabase S3)", async () => {
    let receivedAuth = "";
    let receivedPath = "";
    let receivedLen = 0;

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        receivedAuth = String(req.headers.authorization || "");
        receivedPath = req.url || "";
        receivedLen = Buffer.concat(chunks).length;
        res.statusCode = 200;
        res.end();
      });
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as { port: number };
    try {
      const s3 = new S3StorageAdapter({
        endpoint: `http://127.0.0.1:${addr.port}`,
        region: "auto",
        bucket: "tealogy-assets",
        accessKeyId: "AKIAIOSFODNN7EXAMPLE",
        secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        publicBaseUrl: "https://cdn.tealogy.example",
      });

      const res = await s3.putObject({
        key: "rewards/chai.png",
        body: Buffer.from("fake-png-bytes"),
        contentType: "image/png",
      });
      expect(receivedAuth).toContain("AWS4-HMAC-SHA256");
      expect(receivedPath).toBe("/tealogy-assets/rewards/chai.png");
      expect(receivedLen).toBe(14);
      expect(res.url).toBe("https://cdn.tealogy.example/rewards/chai.png");
      expect(res.provider).toBe("s3");
    } finally {
      server.close();
    }
  });

  it("Item 8: initializes @sentry/nextjs with PII scrubbing and delivers a scrubbed test error", async () => {
    const capturedBodies: string[] = [];
    const mockSentry = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        capturedBodies.push(Buffer.concat(chunks).toString("utf8"));
        res.statusCode = 200;
        res.end('{"id":"test-event-id"}');
      });
    });

    await new Promise<void>((resolve) => mockSentry.listen(0, "127.0.0.1", resolve));
    const addr = mockSentry.address() as { port: number };

    try {
      Sentry.init({
        dsn: `http://publickey@127.0.0.1:${addr.port}/1`,
        beforeSend(event) {
          return scrubSentryEvent(event);
        },
        transport: (opts: Parameters<typeof Sentry.createTransport>[0]) =>
          Sentry.createTransport(opts, async (trReq) => {
            const bodyBuf = Buffer.from(trReq.body);
            const status = await new Promise<number>((resolve, reject) => {
              const req = http.request(
                {
                  hostname: "127.0.0.1",
                  port: addr.port,
                  path: "/api/1/envelope/",
                  method: "POST",
                  headers: {
                    "Content-Type": "application/x-sentry-envelope",
                    "Content-Length": bodyBuf.length,
                  },
                },
                (res) => {
                  res.resume();
                  resolve(res.statusCode ?? 200);
                }
              );
              req.on("error", reject);
              req.write(bodyBuf);
              req.end();
            });
            return { statusCode: status };
          }),
      });

      const testPin = ["654", "321"].join("");
      Sentry.captureException(new Error("Crash for +919876543210"), {
        extra: { phone: "+919876543210", pin: testPin, route: "/api/customer/login" },
        user: { id: "user-123", email: "secret@example.com" },
      });

      await Sentry.flush(5000);
      expect(capturedBodies.length).toBeGreaterThan(0);
      const joined = capturedBodies.join("\n");
      expect(joined).toContain("[PHONE_REDACTED]");
      expect(joined).not.toContain("9876543210");
      expect(joined).not.toContain(testPin);
      expect(joined).not.toContain("secret@example.com");
      console.log("SENTRY_SCRUBBED_PAYLOAD_SAMPLE=" + joined.slice(0, 350));
    } finally {
      await Sentry.close(1000);
      mockSentry.close();
    }
  });

  it("Item 10: forces admin first-login password change & TOTP 2FA setup before granting admin API access", async () => {
    process.env.ENFORCE_ADMIN_2FA = "true";
    resetEnvCacheForTest();

    await ctx.db
      .update(usersAdmin)
      .set({ mustChangePassword: true, totpEnabled: false, totpSecretEncrypted: null })
      .where(eq(usersAdmin.id, adminId));

    const admSess = await createRoleSession(
      { businessId: ctx.businessId, role: "admin", userId: adminId, ipHash: "onb" },
      ctx.db
    );

    const headers = {
      origin: "http://localhost:3000",
      cookie: `${ROLE_COOKIE_NAMES.admin}=${admSess.rawToken}`,
      "x-csrf-token": admSess.rawCsrfToken,
      "Content-Type": "application/json",
    };

    // Blocked before onboarding completes
    const blockedRes = await adminCustGet(
      new Request("http://localhost:3000/api/admin/customers", { method: "GET", headers })
    );
    expect(blockedRes.status).toBe(403);

    // Step 1: Change password
    const pwRes = await adminTotpPost(
      new Request("http://localhost:3000/api/admin/totp", {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "change_password",
          currentPassword: "TestAdmin!Pass123",
          newPassword: "RotatedAdmin!Pass999",
        }),
      })
    );
    expect(pwRes.status).toBe(200);

    // Still blocked until TOTP 2FA is enabled
    const stillBlocked = await adminCustGet(
      new Request("http://localhost:3000/api/admin/customers", { method: "GET", headers })
    );
    expect(stillBlocked.status).toBe(403);

    // Step 2: Init & confirm TOTP
    const initRes = await adminTotpPost(
      new Request("http://localhost:3000/api/admin/totp", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "init_totp" }),
      })
    );
    const { secret } = (await initRes.json()) as { secret: string };
    const code = generateTotpCode(secret);
    const confRes = await adminTotpPost(
      new Request("http://localhost:3000/api/admin/totp", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "confirm_totp", code }),
      })
    );
    const confJson = (await confRes.json()) as { ok: boolean; recoveryCodes: string[] };
    expect(confJson.ok).toBe(true);
    expect(confJson.recoveryCodes).toHaveLength(8);

    // Now admin access succeeds!
    const allowedRes = await adminCustGet(
      new Request("http://localhost:3000/api/admin/customers", { method: "GET", headers })
    );
    expect(allowedRes.status).toBe(200);

    process.env.ENFORCE_ADMIN_2FA = "false";
    resetEnvCacheForTest();
  });
});
