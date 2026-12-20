import { NextResponse } from "next/server";
import { sha256Hex } from "@/lib/codes/crockford";
import { customerLoginSchema } from "@/lib/validation/schemas";
import { verifyRequestOrigin } from "@/server/auth/csrf";
import {
  assertNotLockedOut,
  checkRateLimit,
  clearLoginAttempts,
  recordFailedLogin,
} from "@/server/auth/rate-limit";
import {
  attachSessionCookies,
  createRoleSession,
  getClientIpHash,
} from "@/server/auth/session";
import { verifyTurnstileToken } from "@/server/auth/turnstile";
import { verifyCustomerLogin } from "@/server/services/customer-service";

export async function POST(req: Request) {
  try {
    if (!verifyRequestOrigin(req)) {
      return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
    }

    const ipHash = getClientIpHash(req);
    const rl = await checkRateLimit(`rl:cust:login:${ipHash}`, 20, 300);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many login attempts. Please wait a few minutes." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const parsed = customerLoginSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid mobile number or PIN" }, { status: 400 });
    }

    const turnstileOk = await verifyTurnstileToken(parsed.data.turnstileToken);
    if (!turnstileOk) {
      return NextResponse.json(
        { error: "Bot verification failed. Please retry." },
        { status: 400 }
      );
    }

    const identifierHash = sha256Hex(parsed.data.phone.replace(/\D/g, ""));
    const lock = await assertNotLockedOut("customer", identifierHash, ipHash);
    if (lock.locked) {
      return NextResponse.json(
        { error: "Too many failed attempts. Try again in 15 minutes." },
        { status: 429, headers: { "Retry-After": String(lock.retryAfterSeconds) } }
      );
    }

    const auth = await verifyCustomerLogin({
      phoneRaw: parsed.data.phone,
      pin: parsed.data.pin,
    });

    if (!auth) {
      await recordFailedLogin("customer", identifierHash, ipHash);
      // Generic message to prevent user enumeration
      return NextResponse.json(
        { error: "Invalid mobile number or PIN" },
        { status: 401 }
      );
    }

    await clearLoginAttempts("customer", identifierHash, ipHash);

    const createdSession = await createRoleSession({
      businessId: auth.business.id,
      role: "customer",
      userId: auth.customer.id,
      ipHash,
      userAgent: req.headers.get("user-agent"),
    });

    const res = NextResponse.json({ ok: true });
    attachSessionCookies(res.cookies, "customer", createdSession, req);
    return res;
  } catch {
    return NextResponse.json({ error: "Unable to sign in" }, { status: 500 });
  }
}
