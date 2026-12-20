import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getDb } from "@/server/db";
import { cardCycles, customers, redemptions, stampEvents } from "@/server/db/schema";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "customer");
    const db = getDb();

    const [customer] = await db
      .select({
        id: customers.id,
        memberCode: customers.memberCode,
        name: customers.name,
        phoneE164: customers.phoneE164,
        tcVersionAccepted: customers.tcVersionAccepted,
        tcAcceptedAt: customers.tcAcceptedAt,
        lifetimeStamps: customers.lifetimeStamps,
        createdAt: customers.createdAt,
      })
      .from(customers)
      .where(eq(customers.id, session.userId))
      .limit(1);

    const cycles = await db
      .select()
      .from(cardCycles)
      .where(eq(cardCycles.customerId, session.userId));

    const events = await db
      .select({
        type: stampEvents.type,
        delta: stampEvents.delta,
        localDate: stampEvents.localDate,
        reason: stampEvents.reason,
        createdAt: stampEvents.createdAt,
      })
      .from(stampEvents)
      .where(eq(stampEvents.customerId, session.userId));

    const myRedemptions = await db
      .select({
        status: redemptions.status,
        redeemCode: redemptions.redeemCode,
        fulfilledAt: redemptions.fulfilledAt,
        createdAt: redemptions.createdAt,
      })
      .from(redemptions)
      .where(eq(redemptions.customerId, session.userId));

    return NextResponse.json(
      {
        exportedAt: new Date().toISOString(),
        customer,
        cycles,
        events,
        redemptions: myRedemptions,
      },
      {
        headers: {
          "Content-Disposition": 'attachment; filename="my-loyalty-data.json"',
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (err) {
    return authErrorResponse(err);
  }
}
