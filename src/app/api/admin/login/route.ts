import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { sha256Hex } from "@/lib/codes/crockford";
import { adminLoginSchema } from "@/lib/validation/schemas";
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
import {
  consumeRecoveryCode,
  decryptTotpSecret,
  verifyTotpCode,
} from "@/server/auth/totp";
import { verifyTurnstileToken } from "@/server/auth/turnstile";
import { getDb } from "@/server/db";
import { business, usersAdmin } from "@/server/db/schema";
import { writeAuditLog } from "@/server/services/audit";

export async function GET(req: Request) {
  try {
    const { actor } = await requireRoleAuth(req, "admin", {
      skipCsrf: true,
      allowOnboarding: true,
    });
    const [row] = await getDb()
      .select({
        id: usersAdmin.id,
        name: usersAdmin.name,
        email: usersAdmin.email,
        totpEnabled: usersAdmin.totpEnabled,
        mustChangePassword: usersAdmin.mustChangePassword,
      })
      .from(usersAdmin)
      .where(eq(usersAdmin.id, actor.id))
      .limit(1);

    const [biz] = await getDb()
      .select({ name: business.name })
      .from(business)
      .where(eq(business.id, actor.businessId))
      .limit(1);

    return NextResponse.json({ admin: row, businessName: biz?.name ?? "Loyalty" });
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
    const rl = await checkRateLimit(`rl:admin:login:${ipHash}`, 15, 300);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many login attempts" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const parsed = adminLoginSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
    }

    const turnstileOk = await verifyTurnstileToken(parsed.data.turnstileToken);
    if (!turnstileOk) {
      return NextResponse.json({ error: "Bot verification failed" }, { status: 400 });
    }

    const email = parsed.data.email.toLowerCase();
    const idHash = sha256Hex(email);
    const lock = await assertNotLockedOut("admin", idHash, ipHash);
    if (lock.locked) {
      return NextResponse.json(
        { error: "Account locked for 15 minutes due to failed attempts." },
        { status: 429, headers: { "Retry-After": String(lock.retryAfterSeconds) } }
      );
    }

    const db = getDb();
    const [admin] = await db
      .select()
      .from(usersAdmin)
      .where(eq(usersAdmin.email, email))
      .limit(1);

    if (
      !admin ||
      !admin.isActive ||
      !(await verifyPassword(admin.passwordHash, parsed.data.password))
    ) {
      await recordFailedLogin("admin", idHash, ipHash);
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    if (admin.totpEnabled) {
      if (!parsed.data.totpCode && !parsed.data.recoveryCode) {
        return NextResponse.json(
          { error: "2FA authenticator code required", requireTotp: true },
          { status: 401 }
        );
      }

      let mfaOk = false;
      if (parsed.data.totpCode && admin.totpSecretEncrypted) {
        const secret = decryptTotpSecret(admin.totpSecretEncrypted);
        mfaOk = verifyTotpCode(secret, parsed.data.totpCode);
      } else if (parsed.data.recoveryCode) {
        const consumed = await consumeRecoveryCode(
          admin.recoveryCodesHashes,
          parsed.data.recoveryCode
        );
        if (consumed.matched) {
          mfaOk = true;
          await db
            .update(usersAdmin)
            .set({ recoveryCodesHashes: consumed.remainingHashes })
            .where(eq(usersAdmin.id, admin.id));
        }
      }

      if (!mfaOk) {
        await recordFailedLogin("admin", idHash, ipHash);
        return NextResponse.json({ error: "Invalid 2FA code" }, { status: 401 });
      }
    }

    await clearLoginAttempts("admin", idHash, ipHash);
    await db
      .update(usersAdmin)
      .set({ lastLoginAt: new Date() })
      .where(eq(usersAdmin.id, admin.id));

    const created = await createRoleSession({
      businessId: admin.businessId,
      role: "admin",
      userId: admin.id,
      ipHash,
      userAgent: req.headers.get("user-agent"),
    });

    await writeAuditLog(db, {
      businessId: admin.businessId,
      actorId: admin.id,
      role: "admin",
      action: "admin.login",
      entityType: "users_admin",
      entityId: admin.id,
      ipHash,
    });

    const res = NextResponse.json({
      ok: true,
      totpEnabled: admin.totpEnabled,
      mustChangePassword: admin.mustChangePassword,
    });
    attachSessionCookies(res.cookies, "admin", created, req);
    return res;
  } catch {
    return NextResponse.json({ error: "Unable to sign in" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin", { allowOnboarding: true });
    await revokeSessionById(session.sessionId);
    const res = NextResponse.json({ ok: true });
    clearSessionCookies(res.cookies, "admin", req);
    return res;
  } catch (err) {
    return authErrorResponse(err);
  }
}
