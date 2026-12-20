import { NextResponse } from "next/server";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getClientIpHash } from "@/server/auth/session";
import { checkRateLimit } from "@/server/auth/rate-limit";
import { ensureDbReady } from "@/server/db";
import { LoyaltyError, requestNewCardAfterExpiry } from "@/server/services/loyalty-engine";

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "customer");
    const ipHash = getClientIpHash(req);
    const rl = await checkRateLimit(`rl:cust:newcard:${session.userId}`, 10, 60);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }
    const db = await ensureDbReady();
    const res = await requestNewCardAfterExpiry(
      {
        businessId: session.businessId,
        customerId: session.userId,
        actorType: "customer",
        actorId: session.userId,
        ipHash,
      },
      db
    );
    return NextResponse.json({ ok: true, ...res }, { status: 201 });
  } catch (err) {
    if (err instanceof LoyaltyError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    return authErrorResponse(err);
  }
}
