import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { maskPhoneE164 } from "@/lib/phone";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { checkRateLimit } from "@/server/auth/rate-limit";
import { getClientIpHash } from "@/server/auth/session";
import { getDb } from "@/server/db";
import {
  customers,
  redemptionItems,
  redemptions,
  stampEvents,
  tables,
} from "@/server/db/schema";
import { getPublishedContentBundle } from "@/server/services/content-service";
import { getDefaultBusinessAndSettings } from "@/server/services/customer-service";
import { getLocalDate } from "@/server/services/loyalty-engine";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "cashier");
    const rl = await checkRateLimit(
      `rl:cashier:recent:${session.userId}:${getClientIpHash(req)}`,
      120,
      60
    );
    if (!rl.allowed) {
      return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
    }

    const db = getDb();
    const { biz, cfg } = await getDefaultBusinessAndSettings(db);
    const content = await getPublishedContentBundle(session.businessId, db);
    const now = new Date();
    const nowMs = now.getTime();
    const todayLocal = getLocalDate(now, biz.timezone);
    const undoMs = Math.max(0, cfg.cashierUndoWindowMinutes) * 60_000;

    const formatPhone = (phoneE164: string) =>
      cfg.maskMobileForCashier ? maskPhoneE164(phoneE164) : phoneE164;

    // Today's stamp events (earn + rejected) for this cashier
    const rows = await db
      .select({
        id: stampEvents.id,
        type: stampEvents.type,
        delta: stampEvents.delta,
        voided: stampEvents.voided,
        rejected: stampEvents.rejected,
        rejectReason: stampEvents.rejectReason,
        billAmountPaise: stampEvents.billAmountPaise,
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
          eq(stampEvents.localDate, todayLocal)
        )
      )
      .orderBy(desc(stampEvents.createdAt))
      .limit(25);

    const recentStamps = rows.map((r) => ({
      id: r.id,
      kind: r.rejected ? "rejected" : "stamp",
      customerName: r.customerName,
      maskedPhone: formatPhone(r.customerPhone),
      memberCode: r.memberCode,
      voided: r.voided,
      rejected: r.rejected,
      rejectReason: r.rejectReason,
      billAmountPaise: r.billAmountPaise,
      createdAt: r.createdAt,
      canVoid:
        !r.rejected &&
        !r.voided &&
        r.type === "earn" &&
        undoMs > 0 &&
        nowMs - r.createdAt.getTime() <= undoMs,
    }));

    // Today's fulfilled redemptions by this cashier
    const fulfilledRows = await db
      .select({
        id: redemptions.id,
        redeemCode: redemptions.redeemCode,
        fulfilledAt: redemptions.fulfilledAt,
        customerName: customers.name,
        customerPhone: customers.phoneE164,
      })
      .from(redemptions)
      .innerJoin(customers, eq(customers.id, redemptions.customerId))
      .where(
        and(
          eq(redemptions.businessId, session.businessId),
          eq(redemptions.status, "fulfilled"),
          eq(redemptions.fulfilledById, session.userId)
        )
      )
      .orderBy(desc(redemptions.fulfilledAt))
      .limit(10);

    const recentFulfilled = fulfilledRows
      .filter((r) => r.fulfilledAt && getLocalDate(r.fulfilledAt, biz.timezone) === todayLocal)
      .map((r) => ({
        id: r.id,
        kind: "redemption" as const,
        redeemCode: r.redeemCode,
        customerName: r.customerName,
        maskedPhone: formatPhone(r.customerPhone),
        createdAt: r.fulfilledAt!,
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
          maskedPhone: formatPhone(r.customerPhone),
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
      recentFulfilled,
      pendingRedemptions: pendingWithItems,
      tables: activeTables,
      settings: {
        stampsRequired: cfg.stampsRequired,
        minBillAmountPaise: cfg.minBillAmountPaise,
        currencySymbol: cfg.currencySymbol,
        requireBillReference: cfg.requireBillReference,
        cashierCanSearchByMobile: cfg.cashierCanSearchByMobile,
        maskMobileForCashier: cfg.maskMobileForCashier,
        cashierUndoWindowMinutes: cfg.cashierUndoWindowMinutes,
      },
      content,
    });
  } catch (err) {
    return authErrorResponse(err);
  }
}
