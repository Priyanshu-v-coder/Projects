import { NextResponse } from "next/server";
import { verifyRequestOrigin } from "@/server/auth/csrf";
import { checkRateLimit } from "@/server/auth/rate-limit";
import {
  attachSessionCookies,
  createRoleSession,
  getClientIpHash,
} from "@/server/auth/session";
import { verifyTurnstileToken } from "@/server/auth/turnstile";
import { customerRegisterSchema } from "@/lib/validation/schemas";
import { registerCustomer } from "@/server/services/customer-service";
import { LoyaltyError } from "@/server/services/loyalty-engine";

export async function POST(req: Request) {
  try {
    if (!verifyRequestOrigin(req)) {
      return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
    }

    const ipHash = getClientIpHash(req);
    const rl = await checkRateLimit(`rl:cust:reg:${ipHash}`, 10, 600);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many registration attempts. Please try again shortly." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = (await req.json()) as unknown;
    const parsed = customerRegisterSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }

    const turnstileOk = await verifyTurnstileToken(parsed.data.turnstileToken);
    if (!turnstileOk) {
      return NextResponse.json(
        { error: "Bot verification failed. Please retry." },
        { status: 400 }
      );
    }

    const { customer, business } = await registerCustomer({
      name: parsed.data.name,
      phoneRaw: parsed.data.phone,
      pin: parsed.data.pin,
      acceptedTerms: parsed.data.acceptedTerms,
      ipHash,
      tableToken: parsed.data.tableToken,
    });

    const createdSession = await createRoleSession({
      businessId: business.id,
      role: "customer",
      userId: customer.id,
      ipHash,
      userAgent: req.headers.get("user-agent"),
    });

    const res = NextResponse.json(
      { ok: true, memberCode: customer.memberCode },
      { status: 201 }
    );
    attachSessionCookies(res.cookies, "customer", createdSession, req);
    return res;
  } catch (err) {
    if (err instanceof LoyaltyError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Registration failed" }, { status: 500 });
  }
}
