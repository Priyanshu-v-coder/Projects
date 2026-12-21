import { NextResponse } from "next/server";
import { cashierStampSchema } from "@/lib/validation/schemas";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { checkRateLimit } from "@/server/auth/rate-limit";
import { getClientIpHash } from "@/server/auth/session";
import { issueStamp, LoyaltyError } from "@/server/services/loyalty-engine";

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "cashier");
    const ipHash = getClientIpHash(req);
    const rl = await checkRateLimit(`rl:cashier:stamp:${session.userId}:${ipHash}`, 60, 60);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many stamp requests" }, { status: 429 });
    }

    const parsed = cashierStampSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid stamp payload" },
        { status: 400 }
      );
    }

    const result = await issueStamp({
      businessId: session.businessId,
      customerId: parsed.data.customerId,
      actorType: "cashier",
      actorId: session.userId,
      idempotencyKey: parsed.data.idempotencyKey,
      billAmount: parsed.data.billAmount,
      billReference: parsed.data.billReference,
      tableId: parsed.data.tableId,
      ipHash,
    });

    return NextResponse.json(result);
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
