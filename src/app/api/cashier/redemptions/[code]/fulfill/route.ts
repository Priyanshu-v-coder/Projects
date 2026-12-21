import { NextResponse } from "next/server";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { checkRateLimit } from "@/server/auth/rate-limit";
import { getClientIpHash } from "@/server/auth/session";
import { fulfillRedemption, LoyaltyError } from "@/server/services/loyalty-engine";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const { session } = await requireRoleAuth(req, "cashier");
    const ipHash = getClientIpHash(req);
    const rl = await checkRateLimit(`rl:cashier:redeem:${session.userId}:${ipHash}`, 60, 60);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many redemption requests", code: "RATE_LIMITED" }, { status: 429 });
    }
    const { code } = await params;

    const result = await fulfillRedemption({
      businessId: session.businessId,
      redeemCode: code,
      actorType: "cashier",
      actorId: session.userId,
      ipHash,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof LoyaltyError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    return authErrorResponse(err);
  }
}
