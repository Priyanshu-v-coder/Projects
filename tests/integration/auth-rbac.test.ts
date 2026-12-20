import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  generateMemberCode,
  generateRedeemCode,
  isValidMemberCode,
  isValidRedeemCode,
  sha256Hex,
} from "@/lib/codes/crockford";
import { maskPhoneE164, normalizePhoneE164 } from "@/lib/phone";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import {
  buildTotpUri,
  consumeRecoveryCode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  verifyTotpCode,
} from "@/server/auth/totp";
import {
  assertNotLockedOut,
  checkRateLimit,
  clearLoginAttempts,
  recordFailedLogin,
} from "@/server/auth/rate-limit";
import {
  ROLE_COOKIE_NAMES,
  createRoleSession,
  revokeAllUserSessions,
  validateRoleSession,
} from "@/server/auth/session";
import { HttpAuthError, requireRoleAuth } from "@/server/auth/guards";
import { customers, usersAdmin, usersCashier } from "@/server/db/schema";
import { createTestDb, type TestDbContext } from "../helpers/test-db";

describe("Phase 1 & 2: Codes, Crypto, Sessions, Lockout & Cross-Role Isolation", () => {
  let ctx: TestDbContext;

  beforeAll(async () => {
    ctx = await createTestDb({ includeDemo: true });
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it("generates and validates non-sequential Crockford codes & E.164 phones", () => {
    const m1 = generateMemberCode();
    const m2 = generateMemberCode();
    expect(m1).toHaveLength(10);
    expect(m1).not.toEqual(m2);
    expect(isValidMemberCode(m1)).toBe(true);
    expect(isValidMemberCode(m1.slice(0, 9) + (m1[9] === "0" ? "1" : "0"))).toBe(false);

    const r1 = generateRedeemCode();
    expect(r1.startsWith("RDM")).toBe(true);
    expect(isValidRedeemCode(r1)).toBe(true);

    expect(normalizePhoneE164("98765 43210", "IN")).toBe("+919876543210");
    expect(normalizePhoneE164("+91-9876543210", "IN")).toBe("+919876543210");
    expect(normalizePhoneE164("123", "IN")).toBeNull();
    expect(maskPhoneE164("+919876543210")).toBe("+91 ••••••3210");
  });

  it("hashes and verifies passwords/PINs using Argon2id + pepper", async () => {
    const h = await hashPassword("654321");
    expect(h).toContain("$argon2id$");
    expect(await verifyPassword(h, "654321")).toBe(true);
    expect(await verifyPassword(h, "123456")).toBe(false);
  });

  it("encrypts TOTP secrets with AES-256-GCM, verifies TOTP & consumes recovery codes", async () => {
    const secret = generateTotpSecret();
    const encrypted = encryptTotpSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptTotpSecret(encrypted)).toBe(secret);

    const uri = buildTotpUri("owner@tealogy.example", "Tealogy", secret);
    expect(uri).toContain("otpauth://totp/");

    const nowMs = 1_700_000_000_000;
    const liveCode = generateTotpCode(secret, nowMs);
    expect(verifyTotpCode(secret, liveCode, nowMs)).toBe(true);
    expect(verifyTotpCode(secret, liveCode, nowMs + 30_000)).toBe(true); // +/- 1 step skew
    expect(verifyTotpCode(secret, "000000", nowMs + 600_000)).toBe(false);

    const { plainCodes, hashes } = await generateRecoveryCodes(4);
    expect(plainCodes).toHaveLength(4);
    const hit = await consumeRecoveryCode(hashes, plainCodes[1]!);
    expect(hit.matched).toBe(true);
    expect(hit.remainingHashes).toHaveLength(3);
    const replay = await consumeRecoveryCode(hit.remainingHashes, plainCodes[1]!);
    expect(replay.matched).toBe(false);
  });

  it("enforces login lockout after 5 failed attempts and Postgres rate limiting", async () => {
    const idHash = sha256Hex("9876543210");
    const ipHash = sha256Hex("10.0.0.1");
    await clearLoginAttempts("customer", idHash, ipHash, ctx.db);

    for (let i = 0; i < 4; i++) {
      const res = await recordFailedLogin("customer", idHash, ipHash, ctx.db);
      expect(res.lockedUntil).toBeNull();
    }
    const fifth = await recordFailedLogin("customer", idHash, ipHash, ctx.db);
    expect(fifth.lockedUntil).not.toBeNull();

    const check = await assertNotLockedOut("customer", idHash, ipHash, ctx.db);
    expect(check.locked).toBe(true);
    expect(check.retryAfterSeconds).toBeGreaterThan(0);

    await clearLoginAttempts("customer", idHash, ipHash, ctx.db);
    expect((await assertNotLockedOut("customer", idHash, ipHash, ctx.db)).locked).toBe(false);

    // Rate limit test
    const rl1 = await checkRateLimit("test:rl:key", 2, 60, ctx.db);
    const rl2 = await checkRateLimit("test:rl:key", 2, 60, ctx.db);
    const rl3 = await checkRateLimit("test:rl:key", 2, 60, ctx.db);
    expect(rl1.allowed).toBe(true);
    expect(rl2.allowed).toBe(true);
    expect(rl3.allowed).toBe(false);
  });

  it("isolates role sessions, rejects cross-role cookies, and enforces CSRF + revocation", async () => {
    const [cust] = await ctx.db.select().from(customers).limit(1);
    const [cashier] = await ctx.db.select().from(usersCashier).limit(1);
    const [admin] = await ctx.db.select().from(usersAdmin).limit(1);
    expect(cust && cashier && admin).toBeTruthy();

    const custSess = await createRoleSession(
      { businessId: ctx.businessId, role: "customer", userId: cust!.id, ipHash: "ip1" },
      ctx.db
    );
    const cashierSess = await createRoleSession(
      { businessId: ctx.businessId, role: "cashier", userId: cashier!.id, ipHash: "ip1" },
      ctx.db
    );
    const adminSess = await createRoleSession(
      { businessId: ctx.businessId, role: "admin", userId: admin!.id, ipHash: "ip1" },
      ctx.db
    );

    // Cross-role cookie rejection: customer cookie cannot open cashier or admin endpoints
    const fakeAdminReqWithCustCookie = new Request("http://localhost:3000/api/admin/dashboard", {
      method: "GET",
      headers: {
        cookie: `${ROLE_COOKIE_NAMES.admin}=${custSess.rawToken}`,
      },
    });
    await expect(
      requireRoleAuth(fakeAdminReqWithCustCookie, "admin", { dbOverride: ctx.db })
    ).rejects.toThrow(HttpAuthError);

    // Cashier cookie cannot open admin endpoint
    const fakeAdminReqWithCashierCookie = new Request("http://localhost:3000/api/admin/dashboard", {
      method: "GET",
      headers: {
        cookie: `${ROLE_COOKIE_NAMES.admin}=${cashierSess.rawToken}`,
      },
    });
    await expect(
      requireRoleAuth(fakeAdminReqWithCashierCookie, "admin", { dbOverride: ctx.db })
    ).rejects.toThrow(HttpAuthError);

    // POST without CSRF token is rejected with 403
    const postWithoutCsrf = new Request("http://localhost:3000/api/cashier/stamp", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        cookie: `${ROLE_COOKIE_NAMES.cashier}=${cashierSess.rawToken}`,
      },
    });
    await expect(
      requireRoleAuth(postWithoutCsrf, "cashier", { dbOverride: ctx.db })
    ).rejects.toMatchObject({ status: 403 });

    // POST with valid CSRF token succeeds
    const validPost = new Request("http://localhost:3000/api/cashier/stamp", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        cookie: `${ROLE_COOKIE_NAMES.cashier}=${cashierSess.rawToken}`,
        "x-csrf-token": cashierSess.rawCsrfToken,
      },
    });
    const authRes = await requireRoleAuth(validPost, "cashier", { dbOverride: ctx.db });
    expect(authRes.actor.id).toBe(cashier!.id);

    // Revoking all admin sessions immediately invalidates admin token
    await revokeAllUserSessions("admin", admin!.id, ctx.db);
    expect(await validateRoleSession("admin", adminSess.rawToken, ctx.db)).toBeNull();
  });

  it("enforces append-only trigger on audit_log", async () => {
    // Attempt to delete from customers works, while audit_log cannot be deleted
    const { auditLog } = await import("@/server/db/schema");
    await ctx.db.insert(auditLog).values({
      businessId: ctx.businessId,
      role: "system",
      action: "test.init",
      entityType: "business",
      entityId: ctx.businessId,
    });
    await expect(
      ctx.db.delete(auditLog).where(eq(auditLog.action, "test.init"))
    ).rejects.toThrow();
  });
});
