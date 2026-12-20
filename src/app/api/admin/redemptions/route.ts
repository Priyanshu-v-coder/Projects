import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getClientIpHash } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { customers, redemptionItems, redemptions } from "@/server/db/schema";
import {
  cancelPendingRedemption,
  fulfillRedemption,
  LoyaltyError,
} from "@/server/services/loyalty-engine";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const { searchParams } = new URL(req.url);
    const statusFilter = searchParams.get("status") ?? "all";
    const db = getDb();

    const rows = await db
      .select({
        id: redemptions.id,
        status: redemptions.status,
        redeemCode: redemptions.redeemCode,
        expiresAt: redemptions.expiresAt,
        fulfilledAt: redemptions.fulfilledAt,
        createdAt: redemptions.createdAt,
        customerName: customers.name,
        phoneE164: customers.phoneE164,
      })
      .from(redemptions)
      .innerJoin(customers, eq(customers.id, redemptions.customerId))
      .where(
        and(
          eq(redemptions.businessId, session.businessId),
          statusFilter !== "all" ? eq(redemptions.status, statusFilter) : undefined
        )
      )
      .orderBy(desc(redemptions.createdAt))
      .limit(100);

    const withItems = await Promise.all(
      rows.map(async (r) => {
        const items = await db
          .select()
          .from(redemptionItems)
          .where(eq(redemptionItems.redemptionId, r.id));
        return { ...r, items };
      })
    );

    return NextResponse.json({ redemptions: withItems });
  } catch (err) {
    return authErrorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const body = z
      .object({
        action: z.enum(["fulfill", "cancel"]),
        redemptionId: z.string().uuid().optional(),
        redeemCode: z.string().optional(),
      })
      .safeParse(await req.json());

    if (!body.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    if (body.data.action === "fulfill" && body.data.redeemCode) {
      const res = await fulfillRedemption({
        businessId: session.businessId,
        redeemCode: body.data.redeemCode,
        actorType: "admin",
        actorId: session.userId,
        ipHash: getClientIpHash(req),
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (body.data.action === "cancel" && body.data.redemptionId) {
      const res = await cancelPendingRedemption({
        businessId: session.businessId,
        redemptionId: body.data.redemptionId,
        actorType: "admin",
        actorId: session.userId,
        ipHash: getClientIpHash(req),
      });
      return NextResponse.json({ ok: true, redemption: res });
    }

    return NextResponse.json({ error: "Missing parameters" }, { status: 400 });
  } catch (err) {
    if (err instanceof LoyaltyError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return authErrorResponse(err);
  }
}
