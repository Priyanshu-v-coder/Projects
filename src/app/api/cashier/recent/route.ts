import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { maskPhoneE164 } from "@/lib/phone";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getDb } from "@/server/db";
import {
  customers,
  redemptionItems,
  redemptions,
  stampEvents,
  tables,
} from "@/server/db/schema";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "cashier");
    const db = getDb();

    const rows = await db
      .select({
        id: stampEvents.id,
        type: stampEvents.type,
        delta: stampEvents.delta,
        voided: stampEvents.voided,
        createdAt: stampEvents.createdAt,
        customerName: customers.name,
        customerPhone: customers.phoneE164,
        memberCode: customers.memberCode,
      })
      .from(stampEvents)
      .innerJoin(customers, eq(customers.id, stampEvents.customerId))
      .where(
        and(
          eq(stampEvents.businessId, session.businessId),
          eq(stampEvents.actorType, "cashier"),
          eq(stampEvents.actorId, session.userId),
          eq(stampEvents.type, "earn")
        )
      )
      .orderBy(desc(stampEvents.createdAt))
      .limit(12);

    const nowMs = Date.now();
    const recentStamps = rows.map((r) => ({
      id: r.id,
      customerName: r.customerName,
      maskedPhone: maskPhoneE164(r.customerPhone),
      memberCode: r.memberCode,
      voided: r.voided,
      createdAt: r.createdAt,
      canVoid: !r.voided && nowMs - r.createdAt.getTime() <= 10 * 60_000,
    }));

    const pendingReds = await db
      .select({
        id: redemptions.id,
        redeemCode: redemptions.redeemCode,
        expiresAt: redemptions.expiresAt,
        createdAt: redemptions.createdAt,
        customerName: customers.name,
        customerPhone: customers.phoneE164,
      })
      .from(redemptions)
      .innerJoin(customers, eq(customers.id, redemptions.customerId))
      .where(
        and(
          eq(redemptions.businessId, session.businessId),
          eq(redemptions.status, "pending")
        )
      )
      .orderBy(desc(redemptions.createdAt))
      .limit(15);

    const pendingWithItems = await Promise.all(
      pendingReds.map(async (r) => {
        const items = await db
          .select()
          .from(redemptionItems)
          .where(eq(redemptionItems.redemptionId, r.id));
        return {
          id: r.id,
          redeemCode: r.redeemCode,
          expiresAt: r.expiresAt,
          createdAt: r.createdAt,
          customerName: r.customerName,
          maskedPhone: maskPhoneE164(r.customerPhone),
          items,
        };
      })
    );

    const activeTables = await db
      .select({ id: tables.id, label: tables.label })
      .from(tables)
      .where(
        and(eq(tables.businessId, session.businessId), eq(tables.isActive, true))
      );

    return NextResponse.json({
      recentStamps,
      pendingRedemptions: pendingWithItems,
      tables: activeTables,
    });
  } catch (err) {
    return authErrorResponse(err);
  }
}
