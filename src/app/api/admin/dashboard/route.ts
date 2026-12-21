import { NextResponse } from "next/server";
import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getDb } from "@/server/db";
import {
  cardCycles,
  customers,
  redemptions,
  rewardItems,
  stampEvents,
} from "@/server/db/schema";
import { getDefaultBusinessAndSettings } from "@/server/services/customer-service";
import { getLocalDate } from "@/server/services/loyalty-engine";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const db = getDb();
    const { biz } = await getDefaultBusinessAndSettings(db);
    const now = new Date();
    const todayLocal = getLocalDate(now, biz.timezone);
    const inSevenDays = new Date(now.getTime() + 7 * 86400_000);

    const [membersRow] = await db
      .select({ cnt: sql<number>`COUNT(*)` })
      .from(customers)
      .where(
        and(eq(customers.businessId, session.businessId), isNull(customers.deletedAt))
      );

    const [stampsTodayRow] = await db
      .select({ cnt: sql<number>`COUNT(*)` })
      .from(stampEvents)
      .where(
        and(
          eq(stampEvents.businessId, session.businessId),
          eq(stampEvents.localDate, todayLocal),
          eq(stampEvents.type, "earn"),
          eq(stampEvents.voided, false)
        )
      );

    const [rewardsGivenRow] = await db
      .select({ cnt: sql<number>`COUNT(*)` })
      .from(redemptions)
      .where(
        and(
          eq(redemptions.businessId, session.businessId),
          eq(redemptions.status, "fulfilled")
        )
      );

    const [activeCardsRow] = await db
      .select({ cnt: sql<number>`COUNT(*)` })
      .from(cardCycles)
      .where(
        and(
          eq(cardCycles.businessId, session.businessId),
          inArray(cardCycles.status, ["active", "complete"])
        )
      );

    const recentActivity = await db
      .select({
        id: stampEvents.id,
        type: stampEvents.type,
        delta: stampEvents.delta,
        reason: stampEvents.reason,
        createdAt: stampEvents.createdAt,
        customerName: customers.name,
        memberCode: customers.memberCode,
      })
      .from(stampEvents)
      .innerJoin(customers, eq(customers.id, stampEvents.customerId))
      .where(eq(stampEvents.businessId, session.businessId))
      .orderBy(desc(stampEvents.createdAt))
      .limit(12);

    const expiringSoon = await db
      .select({
        cycleId: cardCycles.id,
        stampsCount: cardCycles.stampsCount,
        stampsRequired: cardCycles.stampsRequired,
        expiresAt: cardCycles.expiresAt,
        customerName: customers.name,
        phoneE164: customers.phoneE164,
      })
      .from(cardCycles)
      .innerJoin(customers, eq(customers.id, cardCycles.customerId))
      .where(
        and(
          eq(cardCycles.businessId, session.businessId),
          eq(cardCycles.status, "active"),
          gte(cardCycles.expiresAt, now),
          lte(cardCycles.expiresAt, inSevenDays)
        )
      )
      .orderBy(cardCycles.expiresAt)
      .limit(15);

    const activeRewards = await db
      .select({ name: rewardItems.name })
      .from(rewardItems)
      .where(
        and(
          eq(rewardItems.businessId, session.businessId),
          eq(rewardItems.isActive, true),
          isNull(rewardItems.deletedAt)
        )
      );

    const sampleRewardNames = new Set([
      "Signature Adrak Chai",
      "Kulhad Masala Tea",
      "Classic Cold Coffee",
      "Iced Peach Lemon Tea",
      "Butter Bun Maska",
      "Peri-Peri Fries",
      "Cheese Garlic Toast",
      "Chocolate Brownie Bite",
      "Elaichi Cardamom Chai",
      "Belgian Hot Chocolate",
    ]);
    const stillHasSampleRewards = activeRewards.some((r) =>
      sampleRewardNames.has(r.name)
    );
    const stillHasDefaultBrand =
      biz.tagline === "Digital Loyalty System" ||
      biz.googleReviewUrl === "https://www.google.com/maps";

    const setupChecklist = [
      {
        id: "replace-sample-rewards-and-brand",
        label: "Replace sample rewards and brand details",
        done: !stillHasSampleRewards && !stillHasDefaultBrand,
        rewardsPending: stillHasSampleRewards,
        brandPending: stillHasDefaultBrand,
      },
    ];

    return NextResponse.json({
      stats: {
        members: Number(membersRow?.cnt ?? 0),
        stampsToday: Number(stampsTodayRow?.cnt ?? 0),
        rewardsGiven: Number(rewardsGivenRow?.cnt ?? 0),
        activeCards: Number(activeCardsRow?.cnt ?? 0),
      },
      setupChecklist,
      recentActivity,
      expiringSoon,
    });
  } catch (err) {
    return authErrorResponse(err);
  }
}
