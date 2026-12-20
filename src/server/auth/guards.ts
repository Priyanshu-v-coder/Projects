import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { getEnv } from "@/server/config/env";
import { getDb, type AppDatabase } from "@/server/db";
import { customers, usersAdmin, usersCashier } from "@/server/db/schema";
import { verifyRequestOrigin, verifySessionCsrf } from "./csrf";
import {
  ROLE_COOKIE_NAMES,
  type SessionRole,
  type ValidatedSession,
  validateRoleSession,
} from "./session";

export class HttpAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function extractCookieFromHeader(req: Request, cookieName: string): string | undefined {
  const header = req.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === cookieName) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}

export async function requireRoleAuth(
  req: Request,
  role: SessionRole,
  options?: { skipCsrf?: boolean; allowOnboarding?: boolean; dbOverride?: AppDatabase }
): Promise<{
  session: ValidatedSession;
  actor: { id: string; name: string; businessId: string; status?: string };
}> {
  if (!options?.skipCsrf && !verifyRequestOrigin(req)) {
    throw new HttpAuthError("Invalid request origin", 403);
  }

  const rawToken = extractCookieFromHeader(req, ROLE_COOKIE_NAMES[role]);
  if (!rawToken) {
    throw new HttpAuthError("Authentication required", 401);
  }
  const session = await validateRoleSession(role, rawToken, options?.dbOverride);
  if (!session) {
    throw new HttpAuthError("Authentication required", 401);
  }

  if (
    !options?.skipCsrf &&
    req.method.toUpperCase() !== "GET" &&
    req.method.toUpperCase() !== "HEAD" &&
    !verifySessionCsrf(req, session.csrfTokenHash)
  ) {
    throw new HttpAuthError("Invalid CSRF token", 403);
  }

  const db = options?.dbOverride ?? getDb();

  if (role === "customer") {
    const [c] = await db
      .select({
        id: customers.id,
        name: customers.name,
        businessId: customers.businessId,
        status: customers.status,
      })
      .from(customers)
      .where(and(eq(customers.id, session.userId), isNull(customers.deletedAt)))
      .limit(1);
    if (!c || c.status !== "active") {
      throw new HttpAuthError("Account unavailable", 403);
    }
    return { session, actor: c };
  }

  if (role === "cashier") {
    const [u] = await db
      .select({
        id: usersCashier.id,
        name: usersCashier.name,
        businessId: usersCashier.businessId,
        isActive: usersCashier.isActive,
      })
      .from(usersCashier)
      .where(eq(usersCashier.id, session.userId))
      .limit(1);
    if (!u || !u.isActive) {
      throw new HttpAuthError("Cashier account inactive", 403);
    }
    return { session, actor: { id: u.id, name: u.name, businessId: u.businessId } };
  }

  const [adm] = await db
    .select({
      id: usersAdmin.id,
      name: usersAdmin.name,
      businessId: usersAdmin.businessId,
      isActive: usersAdmin.isActive,
      mustChangePassword: usersAdmin.mustChangePassword,
      totpEnabled: usersAdmin.totpEnabled,
    })
    .from(usersAdmin)
    .where(eq(usersAdmin.id, session.userId))
    .limit(1);
  if (!adm || !adm.isActive) {
    throw new HttpAuthError("Admin account inactive", 403);
  }
  if (!options?.allowOnboarding) {
    if (adm.mustChangePassword) {
      throw new HttpAuthError("Password change required on first login", 403);
    }
    if (getEnv().enforceAdmin2fa && !adm.totpEnabled) {
      throw new HttpAuthError("TOTP 2FA setup required before admin access", 403);
    }
  }
  return { session, actor: { id: adm.id, name: adm.name, businessId: adm.businessId } };
}

export function authErrorResponse(err: unknown) {
  if (err instanceof HttpAuthError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}
