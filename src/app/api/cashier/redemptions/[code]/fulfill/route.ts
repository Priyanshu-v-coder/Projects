import { NextResponse } from "next/server";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getClientIpHash } from "@/server/auth/session";
import { fulfillRedemption, LoyaltyError } from "@/server/services/loyalty-engine";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const { session } = await requireRoleAuth(req, "cashier");
    const { code } = await params;

    const result = await fulfillRedemption({
      businessId: session.businessId,
      redeemCode: code,
      actorType: "cashier",
      actorId: session.userId,
      ipHash: getClientIpHash(req),
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof LoyaltyError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return authErrorResponse(err);
  }
}
