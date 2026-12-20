import { NextResponse } from "next/server";
import { z } from "zod";
import { createRedemptionSchema } from "@/lib/validation/schemas";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getClientIpHash } from "@/server/auth/session";
import {
  cancelPendingRedemption,
  createPendingRedemption,
  LoyaltyError,
} from "@/server/services/loyalty-engine";

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "customer");
    const parsed = createRedemptionSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid reward selection" },
        { status: 400 }
      );
    }

    const result = await createPendingRedemption({
      businessId: session.businessId,
      customerId: session.userId,
      rewardItemIds: parsed.data.rewardItemIds,
      ipHash: getClientIpHash(req),
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof LoyaltyError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return authErrorResponse(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "customer");
    const body = z.object({ redemptionId: z.string().uuid() }).safeParse(await req.json());
    if (!body.success) {
      return NextResponse.json({ error: "redemptionId required" }, { status: 400 });
    }

    const updated = await cancelPendingRedemption({
      businessId: session.businessId,
      redemptionId: body.data.redemptionId,
      actorType: "customer",
      actorId: session.userId,
      ipHash: getClientIpHash(req),
    });

    return NextResponse.json({ ok: true, redemption: updated });
  } catch (err) {
    if (err instanceof LoyaltyError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return authErrorResponse(err);
  }
}
