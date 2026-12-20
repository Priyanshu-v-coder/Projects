import { NextResponse } from "next/server";
import { cashierVoidSchema } from "@/lib/validation/schemas";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getClientIpHash } from "@/server/auth/session";
import { LoyaltyError, voidStamp } from "@/server/services/loyalty-engine";

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "cashier");
    const parsed = cashierVoidSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid void request" },
        { status: 400 }
      );
    }

    const res = await voidStamp({
      businessId: session.businessId,
      stampEventId: parsed.data.stampEventId,
      actorType: "cashier",
      actorId: session.userId,
      reason: parsed.data.reason,
      ipHash: getClientIpHash(req),
    });

    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    if (err instanceof LoyaltyError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (
      !(err instanceof Error && "status" in err && typeof err.status === "number")
    ) {
      console.error("cashier.void unexpected error:", err);
    }
    return authErrorResponse(err);
  }
}
