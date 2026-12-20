import { cookies } from "next/headers";
import { and, eq, gt } from "drizzle-orm";
import { generateOpaqueToken, sha256Hex } from "@/lib/codes/crockford";
import { getEnv } from "@/server/config/env";
import { ensureDbReady, type AppDatabase } from "@/server/db";
import { sessions } from "@/server/db/schema";

export type SessionRole = "customer" | "cashier" | "admin";

export const ROLE_COOKIE_NAMES: Record<SessionRole, string> = {
  customer: "tl_cust_sid",
  cashier: "tl_cashier_sid",
  admin: "tl_admin_sid",
};

export const ROLE_CSRF_COOKIE_NAMES: Record<SessionRole, string> = {
  customer: "tl_cust_csrf",
  cashier: "tl_cashier_csrf",
  admin: "tl_admin_csrf",
};

const ROLE_TTL_SECONDS: Record<SessionRole, number> = {
  customer: 90 * 24 * 60 * 60, // 90 days
  cashier: 12 * 60 * 60, // 12 hours
  admin: 8 * 60 * 60, // 8 hours absolute
};

const ADMIN_IDLE_MS = 30 * 60 * 1000; // 30 minutes idle timeout

export function getClientIpHash(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  const ip = fwd || realIp || "0.0.0.0";
  return sha256Hex(`${getEnv().passwordPepper}:ip:${ip}`);
}

export function isSecureCookie(req?: Request): boolean {
  if (getEnv().isProduction) return true;
  if (!req) return false;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (proto) return proto === "https";
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export interface CreatedSession {
  sessionId: string;
  rawToken: string;
  rawCsrfToken: string;
  expiresAt: Date;
}

export async function createRoleSession(
  params: {
    businessId: string;
    role: SessionRole;
    userId: string;
    ipHash: string;
    userAgent?: string | null;
  },
  dbOverride?: AppDatabase
): Promise<CreatedSession> {
  const db = dbOverride ?? (await ensureDbReady());
  const rawToken = generateOpaqueToken(32);
  const rawCsrfToken = generateOpaqueToken(24);
  const expiresAt = new Date(Date.now() + ROLE_TTL_SECONDS[params.role] * 1000);

  const [created] = await db
    .insert(sessions)
    .values({
      businessId: params.businessId,
      role: params.role,
      userId: params.userId,
      tokenHash: sha256Hex(rawToken),
      csrfTokenHash: sha256Hex(rawCsrfToken),
      expiresAt,
      lastSeenAt: new Date(),
      ipHash: params.ipHash,
      userAgent: (params.userAgent || "").slice(0, 200),
    })
    .returning({ id: sessions.id });

  if (!created) throw new Error("Failed to persist session");

  return {
    sessionId: created.id,
    rawToken,
    rawCsrfToken,
    expiresAt,
  };
}

export function attachSessionCookies(
  cookiesTarget: {
    set: (name: string, value: string, options: Record<string, unknown>) => void;
  },
  role: SessionRole,
  created: CreatedSession,
  req?: Request
) {
  const maxAge = ROLE_TTL_SECONDS[role];
  const secure = isSecureCookie(req);

  cookiesTarget.set(ROLE_COOKIE_NAMES[role], created.rawToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge,
  });

  // Readable by client JS on the same origin to send `x-csrf-token` header
  cookiesTarget.set(ROLE_CSRF_COOKIE_NAMES[role], created.rawCsrfToken, {
    httpOnly: false,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge,
  });
}

export function clearSessionCookies(
  cookiesTarget: {
    set: (name: string, value: string, options: Record<string, unknown>) => void;
  },
  role: SessionRole,
  req?: Request
) {
  const secure = isSecureCookie(req);
  cookiesTarget.set(ROLE_COOKIE_NAMES[role], "", {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  cookiesTarget.set(ROLE_CSRF_COOKIE_NAMES[role], "", {
    httpOnly: false,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export interface ValidatedSession {
  sessionId: string;
  businessId: string;
  role: SessionRole;
  userId: string;
  csrfTokenHash: string;
}

export async function validateRoleSession(
  role: SessionRole,
  rawToken?: string,
  dbOverride?: AppDatabase
): Promise<ValidatedSession | null> {
  const token = rawToken ?? (await cookies()).get(ROLE_COOKIE_NAMES[role])?.value;
  if (!token) return null;

  const db = dbOverride ?? (await ensureDbReady());
  const tokenHash = sha256Hex(token);
  const now = new Date();

  const [row] = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.role, role),
        eq(sessions.tokenHash, tokenHash),
        gt(sessions.expiresAt, now)
      )
    )
    .limit(1);

  if (!row) return null;

  // Enforce 30-minute idle timeout for admin sessions
  if (role === "admin" && now.getTime() - row.lastSeenAt.getTime() > ADMIN_IDLE_MS) {
    await db.delete(sessions).where(eq(sessions.id, row.id));
    return null;
  }

  // Update lastSeenAt (throttled to > 60s to avoid excess writes)
  if (now.getTime() - row.lastSeenAt.getTime() > 60_000) {
    await db
      .update(sessions)
      .set({ lastSeenAt: now })
      .where(eq(sessions.id, row.id));
  }

  return {
    sessionId: row.id,
    businessId: row.businessId,
    role,
    userId: row.userId,
    csrfTokenHash: row.csrfTokenHash,
  };
}

export async function revokeSessionById(sessionId: string, dbOverride?: AppDatabase) {
  const db = dbOverride ?? (await ensureDbReady());
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

export async function revokeAllUserSessions(
  role: SessionRole,
  userId: string,
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? (await ensureDbReady());
  await db
    .delete(sessions)
    .where(and(eq(sessions.role, role), eq(sessions.userId, userId)));
}
