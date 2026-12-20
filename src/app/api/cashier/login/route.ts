import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { sha256Hex } from "@/lib/codes/crockford";
import { cashierLoginSchema } from "@/lib/validation/schemas";
import { verifyRequestOrigin } from "@/server/auth/csrf";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { verifyPassword } from "@/server/auth/password";
import {
  assertNotLockedOut,
  checkRateLimit,
  clearLoginAttempts,
  recordFailedLogin,
} from "@/server/auth/rate-limit";
import {
  attachSessionCookies,
  clearSessionCookies,
  createRoleSession,
  getClientIpHash,
  revokeSessionById,
} from "@/server/auth/session";
import { getDb } from "@/server/db";
import { usersCashier } from "@/server/db/schema";
import { writeAuditLog } from "@/server/services/audit";
import { getDefaultBusinessAndSettings } from "@/server/services/customer-service";

export async function GET(req: Request) {
  try {
    const { actor } = await requireRoleAuth(req, "cashier", { skipCsrf: true });
    return NextResponse.json({ cashier: actor });
  } catch (err) {
    return authErrorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    if (!verifyRequestOrigin(req)) {
      return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
    }

    const ipHash = getClientIpHash(req);
    const rl = await checkRateLimit(`rl:cashier:login:${ipHash}`, 20, 300);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many login attempts" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const parsed = cashierLoginSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
    }

    const username = parsed.data.username.toLowerCase();
    const idHash = sha256Hex(username);
    const lock = await assertNotLockedOut("cashier", idHash, ipHash);
    if (lock.locked) {
      return NextResponse.json(
        { error: "Account temporarily locked. Try again in 15 minutes." },
        { status: 429, headers: { "Retry-After": String(lock.retryAfterSeconds) } }
      );
    }

    const { biz } = await getDefaultBusinessAndSettings();
    const db = getDb();
    const [cashier] = await db
      .select()
      .from(usersCashier)
      .where(
        and(
          eq(usersCashier.businessId, biz.id),
          eq(usersCashier.username, username)
        )
      )
      .limit(1);

    if (
      !cashier ||
      !cashier.isActive ||
      !(await verifyPassword(cashier.passwordHash, parsed.data.password))
    ) {
      await recordFailedLogin("cashier", idHash, ipHash);
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    await clearLoginAttempts("cashier", idHash, ipHash);
    await db
      .update(usersCashier)
      .set({ lastLoginAt: new Date() })
      .where(eq(usersCashier.id, cashier.id));

    const created = await createRoleSession({
      businessId: biz.id,
      role: "cashier",
      userId: cashier.id,
      ipHash,
      userAgent: req.headers.get("user-agent"),
    });

    await writeAuditLog(db, {
      businessId: biz.id,
      actorId: cashier.id,
      role: "cashier",
      action: "cashier.login",
      entityType: "users_cashier",
      entityId: cashier.id,
      ipHash,
    });

    const res = NextResponse.json({
      ok: true,
      cashier: { id: cashier.id, name: cashier.name },
    });
    attachSessionCookies(res.cookies, "cashier", created, req);
    return res;
  } catch {
    return NextResponse.json({ error: "Unable to sign in" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "cashier");
    await revokeSessionById(session.sessionId);
    const res = NextResponse.json({ ok: true });
    clearSessionCookies(res.cookies, "cashier", req);
    return res;
  } catch (err) {
    return authErrorResponse(err);
  }
}
