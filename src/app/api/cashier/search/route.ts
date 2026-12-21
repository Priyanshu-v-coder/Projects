import { NextResponse } from "next/server";
import { and, desc, eq, ilike, inArray, isNull, or } from "drizzle-orm";
import {
  isValidMemberCode,
  isValidRedeemCode,
  normalizeCrockfordInput,
} from "@/lib/codes/crockford";
import { maskPhoneE164, normalizePhoneE164 } from "@/lib/phone";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { checkRateLimit } from "@/server/auth/rate-limit";
import { getClientIpHash } from "@/server/auth/session";
import { getDb } from "@/server/db";
import {
  cardCycles,
  customers,
  redemptionItems,
  redemptions,
  stampEvents,
} from "@/server/db/schema";
import { getDefaultBusinessAndSettings } from "@/server/services/customer-service";
import { getLocalDate, syncCycleExpiryTx } from "@/server/services/loyalty-engine";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "cashier");
    const rl = await checkRateLimit(
      `rl:cashier:search:${session.userId}:${getClientIpHash(req)}`,
      120,
      60
    );
    if (!rl.allowed) {
      return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
    }

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get("q") ?? "").trim();
    if (!q) {
      return NextResponse.json({ error: "Search query required" }, { status: 400 });
    }

    const db = getDb();
    const { biz, cfg } = await getDefaultBusinessAndSettings(db);
    const now = new Date();
    const localDate = getLocalDate(now, biz.timezone);

    const formatPhone = (phoneE164: string) =>
      cfg.maskMobileForCashier ? maskPhoneE164(phoneE164) : phoneE164;

    // 1. Check if query is a Redemption Code (RDM...)
    const normalizedCode = normalizeCrockfordInput(q);
    if (isValidRedeemCode(normalizedCode)) {
      const [red] = await db
        .select()
        .from(redemptions)
        .where(
          and(
            eq(redemptions.businessId, session.businessId),
            eq(redemptions.redeemCode, normalizedCode)
          )
        )
        .limit(1);

      if (!red) {
        return NextResponse.json(
          { error: "No matching code found.", code: "CODE_NOT_FOUND" },
          { status: 404 }
        );
      }

      const [cust] = await db
        .select()
        .from(customers)
        .where(eq(customers.id, red.customerId))
        .limit(1);

      const items = await db
        .select()
        .from(redemptionItems)
        .where(eq(redemptionItems.redemptionId, red.id));

      return NextResponse.json({
        mode: "redemption",
        redemption: { ...red, items },
        customer: cust
          ? {
              id: cust.id,
              name: cust.name,
              maskedPhone: formatPhone(cust.phoneE164),
              memberCode: cust.memberCode,
              status: cust.status,
            }
          : null,
      });
    }

    // 2. Enforce cashier_can_search_by_mobile on the SERVER + validate check digit before querying
    let matchedCustomers: Array<typeof customers.$inferSelect> = [];
    if (isValidMemberCode(normalizedCode)) {
      matchedCustomers = await db
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.businessId, session.businessId),
            eq(customers.memberCode, normalizedCode),
            isNull(customers.deletedAt)
          )
        )
        .limit(1);
    } else {
      if (!cfg.cashierCanSearchByMobile) {
        // Return identical response for malformed and unknown codes (do not query DB)
        return NextResponse.json(
          { error: "No matching code found.", code: "CODE_NOT_FOUND" },
          { status: 404 }
        );
      }
      const e164 = normalizePhoneE164(q, biz.defaultCountry as "IN");
      if (e164) {
        matchedCustomers = await db
          .select()
          .from(customers)
          .where(
            and(
              eq(customers.businessId, session.businessId),
              eq(customers.phoneE164, e164),
              isNull(customers.deletedAt)
            )
          )
          .limit(1);
      } else {
        const digits = q.replace(/\D/g, "");
        matchedCustomers = await db
          .select()
          .from(customers)
          .where(
            and(
              eq(customers.businessId, session.businessId),
              isNull(customers.deletedAt),
              digits.length >= 4
                ? or(
                    ilike(customers.phoneE164, `%${digits}`),
                    ilike(customers.name, `%${q}%`)
                  )
                : ilike(customers.name, `%${q}%`)
            )
          )
          .limit(8);
      }
    }

    if (matchedCustomers.length === 0) {
      return NextResponse.json(
        { error: "No matching code found.", code: "CODE_NOT_FOUND" },
        { status: 404 }
      );
    }

    if (matchedCustomers.length > 1) {
      return NextResponse.json({
        mode: "multiple",
        matches: matchedCustomers.map((c) => ({
          id: c.id,
          name: c.name,
          maskedPhone: formatPhone(c.phoneE164),
          memberCode: c.memberCode,
          status: c.status,
        })),
      });
    }

    const cust = matchedCustomers[0]!;

    // Sync lazy expiry before showing cashier balance
    await db.transaction(async (tx) => {
      await syncCycleExpiryTx(tx, session.businessId, cust.id, biz.timezone, now);
    });

    const [openCycle] = await db
      .select()
      .from(cardCycles)
      .where(
        and(
          eq(cardCycles.customerId, cust.id),
          inArray(cardCycles.status, ["active", "complete"])
        )
      )
      .limit(1);

    const [latestExpiredCycle] = !openCycle
      ? await db
          .select()
          .from(cardCycles)
          .where(
            and(
              eq(cardCycles.customerId, cust.id),
              inArray(cardCycles.status, ["expired", "archived"])
            )
          )
          .orderBy(desc(cardCycles.createdAt))
          .limit(1)
      : [];

    const todayEarns = await db
      .select({ id: stampEvents.id })
      .from(stampEvents)
      .where(
        and(
          eq(stampEvents.customerId, cust.id),
          eq(stampEvents.type, "earn"),
          eq(stampEvents.voided, false),
          eq(stampEvents.rejected, false),
          eq(stampEvents.localDate, localDate)
        )
      );

    let blockReason: string | null = null;
    let blockCode: string | null = null;
    const cardStatus: string = openCycle
      ? openCycle.status
      : latestExpiredCycle
        ? latestExpiredCycle.status
        : "none";

    if (cust.status !== "active") {
      blockReason = "Customer card is deactivated";
      blockCode = "CUSTOMER_BLOCKED";
    } else if (latestExpiredCycle && !openCycle) {
      blockReason =
        latestExpiredCycle.status === "archived"
          ? "This card is archived and cannot collect stamps."
          : "This card has expired and cannot collect stamps.";
      blockCode = "CARD_EXPIRED";
    } else if (cfg.staffPhoneBlocklist.includes(cust.phoneE164)) {
      blockReason = "Staff blocklisted number";
      blockCode = "STAFF_BLOCKLIST";
    } else if (openCycle?.status === "complete") {
      blockReason = `Card is complete (${openCycle.stampsCount}/${openCycle.stampsRequired}) — redeem first`;
      blockCode = "CARD_COMPLETE";
    } else if (cfg.dailyLimitEnabled && todayEarns.length >= cfg.maxStampsPerDay) {
      blockReason = "Already stamped today";
      blockCode = "DAILY_LIMIT_REACHED";
    } else if (cfg.minStampGapMinutes > 0) {
      const [lastEarn] = await db
        .select({ createdAt: stampEvents.createdAt })
        .from(stampEvents)
        .where(
          and(
            eq(stampEvents.customerId, cust.id),
            eq(stampEvents.type, "earn"),
            eq(stampEvents.voided, false),
            eq(stampEvents.rejected, false)
          )
        )
        .orderBy(desc(stampEvents.createdAt))
        .limit(1);
      if (lastEarn) {
        const diff = now.getTime() - lastEarn.createdAt.getTime();
        const gap = cfg.minStampGapMinutes * 60_000;
        if (diff < gap) {
          blockReason = `Cooldown: ${Math.ceil((gap - diff) / 60_000)}m remaining`;
          blockCode = "COOLDOWN_ACTIVE";
        }
      }
    }

    const [pendingRedemption] = openCycle
      ? await db
          .select()
          .from(redemptions)
          .where(
            and(
              eq(redemptions.cycleId, openCycle.id),
              eq(redemptions.status, "pending")
            )
          )
          .limit(1)
      : [];

    const pendingItems = pendingRedemption
      ? await db
          .select()
          .from(redemptionItems)
          .where(eq(redemptionItems.redemptionId, pendingRedemption.id))
      : [];

    return NextResponse.json({
      mode: "customer",
      customer: {
        id: cust.id,
        name: cust.name,
        maskedPhone: formatPhone(cust.phoneE164),
        memberCode: cust.memberCode,
        status: cust.status,
      },
      cycle: openCycle ?? null,
      cardStatus,
      stampsRequired: cfg.stampsRequired,
      minBillAmount: Number(cfg.minBillAmount),
      minBillAmountPaise: cfg.minBillAmountPaise,
      currencySymbol: cfg.currencySymbol,
      requireBillReference: cfg.requireBillReference,
      cashierCanSearchByMobile: cfg.cashierCanSearchByMobile,
      maskMobileForCashier: cfg.maskMobileForCashier,
      cashierUndoWindowMinutes: cfg.cashierUndoWindowMinutes,
      eligible: blockReason === null,
      blockReason,
      blockCode,
      pendingRedemption: pendingRedemption
        ? { ...pendingRedemption, items: pendingItems }
        : null,
    });
  } catch (err) {
    return authErrorResponse(err);
  }
}
