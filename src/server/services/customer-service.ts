import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { generateMemberCode, sha256Hex } from "@/lib/codes/crockford";
import { normalizePhoneE164 } from "@/lib/phone";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { ensureDbReady, getDb, isPgUniqueViolation, type AppDatabase } from "@/server/db";
import { getPublishedContentBundle } from "./content-service";
import {
  business,
  cardCycles,
  customers,
  redemptionItems,
  redemptions,
  rewardItems,
  settings,
  stampEvents,
  termsVersions,
} from "@/server/db/schema";
import { writeAuditLog } from "./audit";
import {
  addCalendarMonths,
  getLocalDate,
  LoyaltyError,
  syncCycleExpiryTx,
} from "./loyalty-engine";

export async function getDefaultBusinessAndSettings(dbOverride?: AppDatabase) {
  const db = dbOverride ?? (await ensureDbReady());
  const [biz] = await db.select().from(business).limit(1);
  if (!biz) throw new LoyaltyError("Business not initialized", 500, "NO_BUSINESS");
  const [cfg] = await db
    .select()
    .from(settings)
    .where(eq(settings.businessId, biz.id))
    .limit(1);
  if (!cfg) throw new LoyaltyError("Settings not initialized", 500, "NO_SETTINGS");
  return { biz, cfg };
}

export async function registerCustomer(
  params: {
    name: string;
    phoneRaw: string;
    pin: string;
    acceptedTerms: boolean;
    ipHash: string;
    tableToken?: string;
    now?: Date;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? getDb();
  const now = params.now ?? new Date();
  const { biz, cfg } = await getDefaultBusinessAndSettings(db);

  if (!params.acceptedTerms) {
    throw new LoyaltyError("You must accept the Terms & Conditions", 400, "TC_REQUIRED");
  }

  const pinRegex = new RegExp(`^\\d{${cfg.pinLength}}$`);
  if (!pinRegex.test(params.pin)) {
    throw new LoyaltyError(
      `PIN must be exactly ${cfg.pinLength} digits`,
      400,
      "INVALID_PIN_LENGTH"
    );
  }

  const phoneE164 = normalizePhoneE164(
    params.phoneRaw,
    biz.defaultCountry as "IN"
  );
  if (!phoneE164) {
    throw new LoyaltyError("Enter a valid mobile number", 400, "INVALID_PHONE");
  }

  const [currentTerms] = await db
    .select()
    .from(termsVersions)
    .where(and(eq(termsVersions.businessId, biz.id), eq(termsVersions.isCurrent, true)))
    .limit(1);

  const pinHash = await hashPassword(params.pin);

  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(
          and(
            eq(customers.businessId, biz.id),
            eq(customers.phoneE164, phoneE164)
          )
        )
        .limit(1);

      if (existing) {
        throw new LoyaltyError(
          "Unable to register with these details. If you already have a card, please log in.",
          409,
          "PHONE_EXISTS"
        );
      }

      const memberCode = generateMemberCode();
      const welcomeCount = cfg.welcomeStampEnabled ? 1 : 0;

      const [customer] = await tx
        .insert(customers)
        .values({
          businessId: biz.id,
          memberCode,
          name: params.name.trim(),
          phoneE164,
          pinHash,
          status: "active",
          tcVersionAccepted: currentTerms?.version ?? 1,
          tcAcceptedAt: now,
          tcIpHash: params.ipHash,
          lifetimeStamps: welcomeCount,
          createdBy: "self",
        })
        .returning();

      if (!customer) throw new Error("Failed to create customer");

      const startedAt = welcomeCount > 0 ? now : null;
      const expiresAt = welcomeCount > 0 ? addCalendarMonths(now, cfg.expiryMonths) : null;

      const [cycle] = await tx
        .insert(cardCycles)
        .values({
          businessId: biz.id,
          customerId: customer.id,
          status: "active",
          stampsCount: welcomeCount,
          stampsRequired: cfg.stampsRequired,
          startedAt,
          expiresAt,
        })
        .returning();

      if (welcomeCount > 0 && cycle) {
        await tx.insert(stampEvents).values({
          businessId: biz.id,
          customerId: customer.id,
          cycleId: cycle.id,
          type: "welcome",
          delta: 1,
          actorType: "system",
          reason: "Welcome stamp on registration",
          idempotencyKey: `welcome-${customer.id}`,
          localDate: getLocalDate(now, biz.timezone),
          createdAt: now,
        });
      }

      await writeAuditLog(tx as unknown as AppDatabase, {
        businessId: biz.id,
        actorId: customer.id,
        role: "customer",
        action: "customer.registered",
        entityType: "customer",
        entityId: customer.id,
        after: { memberCode, welcomeStamp: welcomeCount > 0 },
        ipHash: params.ipHash,
      });

      return { customer, cycle, business: biz };
    });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      throw new LoyaltyError(
        "Unable to register with these details. If you already have a card, please log in.",
        409,
        "PHONE_EXISTS"
      );
    }
    throw err;
  }
}

export async function verifyCustomerLogin(
  params: {
    phoneRaw: string;
    pin: string;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? getDb();
  const { biz } = await getDefaultBusinessAndSettings(db);
  const phoneE164 = normalizePhoneE164(
    params.phoneRaw,
    biz.defaultCountry as "IN"
  );
  if (!phoneE164) return null;

  const [cust] = await db
    .select()
    .from(customers)
    .where(
      and(
        eq(customers.businessId, biz.id),
        eq(customers.phoneE164, phoneE164),
        isNull(customers.deletedAt)
      )
    )
    .limit(1);

  if (!cust || cust.status === "blocked") return null;
  const ok = await verifyPassword(cust.pinHash, params.pin);
  if (!ok) return null;
  return { customer: cust, business: biz };
}

export async function getCustomerCardView(
  customerId: string,
  businessId: string,
  now = new Date(),
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? getDb();
  const { biz, cfg } = await getDefaultBusinessAndSettings(db);

  // Run lazy expiry check inside transaction
  await db.transaction(async (tx) => {
    await syncCycleExpiryTx(tx, businessId, customerId, biz.timezone, now);
  });

  const [cust] = await db
    .select({
      id: customers.id,
      name: customers.name,
      memberCode: customers.memberCode,
      status: customers.status,
      tcVersionAccepted: customers.tcVersionAccepted,
      lifetimeStamps: customers.lifetimeStamps,
    })
    .from(customers)
    .where(and(eq(customers.id, customerId), isNull(customers.deletedAt)))
    .limit(1);

  if (!cust) throw new LoyaltyError("Customer not found", 404, "NOT_FOUND");

  const [openCycle] = await db
    .select()
    .from(cardCycles)
    .where(
      and(
        eq(cardCycles.customerId, customerId),
        inArray(cardCycles.status, ["active", "complete"])
      )
    )
    .limit(1);

  const [lastExpired] = !openCycle
    ? await db
        .select()
        .from(cardCycles)
        .where(
          and(
            eq(cardCycles.customerId, customerId),
            inArray(cardCycles.status, ["expired", "archived"])
          )
        )
        .orderBy(desc(cardCycles.updatedAt))
        .limit(1)
    : [];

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

  const activeRewards = await db
    .select({
      id: rewardItems.id,
      name: rewardItems.name,
      description: rewardItems.description,
      imageUrl: rewardItems.imageUrl,
      sortOrder: rewardItems.sortOrder,
    })
    .from(rewardItems)
    .where(
      and(
        eq(rewardItems.businessId, businessId),
        eq(rewardItems.isActive, true),
        isNull(rewardItems.deletedAt)
      )
    )
    .orderBy(rewardItems.sortOrder)
    .limit(10);

  const [currentTerms] = await db
    .select()
    .from(termsVersions)
    .where(
      and(eq(termsVersions.businessId, businessId), eq(termsVersions.isCurrent, true))
    )
    .limit(1);

  const history = await db
    .select({
      id: stampEvents.id,
      type: stampEvents.type,
      delta: stampEvents.delta,
      localDate: stampEvents.localDate,
      createdAt: stampEvents.createdAt,
    })
    .from(stampEvents)
    .where(and(eq(stampEvents.customerId, customerId), eq(stampEvents.rejected, false)))
    .orderBy(desc(stampEvents.createdAt))
    .limit(20);

  const content = await getPublishedContentBundle(businessId, dbOverride);

  const [redeemedCountRow] = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(redemptions)
    .where(
      and(eq(redemptions.customerId, customerId), eq(redemptions.status, "fulfilled"))
    );

  const requiresTermsReaccept = Boolean(
    currentTerms &&
      currentTerms.isMaterialChange &&
      cust.tcVersionAccepted < currentTerms.version
  );

  return {
    customer: cust,
    business: {
      name: biz.name,
      tagline: biz.tagline,
      logoUrl: biz.logoUrl,
      theme: biz.theme,
      googleReviewUrl: biz.googleReviewUrl,
      menuMode: biz.menuMode as "link" | "pdf" | "list",
      menuUrl: biz.menuUrl,
      swiggyUrl: biz.swiggyUrl,
      announcement: biz.announcement,
    },
    settings: {
      stampsRequired: cfg.stampsRequired,
      rewardPickCount: cfg.rewardPickCount,
      pinLength: cfg.pinLength,
      customerCodeType: cfg.customerCodeType as "code128" | "qr",
      showTransactionHistory: cfg.showTransactionHistory,
      newCardMode: cfg.newCardMode as "customer_requests" | "automatic_on_next_visit",
      welcomeStampEnabled: cfg.welcomeStampEnabled,
    },
    content,
    cycle: openCycle
      ? {
          id: openCycle.id,
          status: openCycle.status as "active" | "complete" | "redeemed" | "expired",
          stampsCount: openCycle.stampsCount,
          stampsRequired: openCycle.stampsRequired,
          startedAt: openCycle.startedAt ? openCycle.startedAt.toISOString() : null,
          expiresAt: openCycle.expiresAt ? openCycle.expiresAt.toISOString() : null,
          completedAt: openCycle.completedAt ? openCycle.completedAt.toISOString() : null,
          claimExpiresAt: openCycle.claimExpiresAt
            ? openCycle.claimExpiresAt.toISOString()
            : null,
        }
      : null,
    recentlyExpired: Boolean(!openCycle && lastExpired),
    pendingRedemption: pendingRedemption
      ? {
          id: pendingRedemption.id,
          redeemCode: pendingRedemption.redeemCode,
          pickCountRequired: pendingRedemption.pickCountRequired,
          expiresAt: pendingRedemption.expiresAt.toISOString(),
          items: pendingItems.map((i) => ({
            id: i.id,
            itemNameSnapshot: i.itemNameSnapshot,
          })),
        }
      : null,
    rewardsCatalog: activeRewards,
    terms: currentTerms
      ? {
          version: currentTerms.version,
          bodyHtmlSanitized: currentTerms.bodyHtmlSanitized,
        }
      : null,
    requiresTermsReaccept,
    history: history.map((h) => ({
      id: h.id,
      type: h.type,
      delta: h.delta,
      localDate: h.localDate,
      createdAt: h.createdAt.toISOString(),
    })),
    rewardsEnjoyed: Number(redeemedCountRow?.count ?? 0),
  };
}

export async function acceptTermsUpdate(
  customerId: string,
  businessId: string,
  ipHash: string,
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? getDb();
  const [currentTerms] = await db
    .select()
    .from(termsVersions)
    .where(and(eq(termsVersions.businessId, businessId), eq(termsVersions.isCurrent, true)))
    .limit(1);
  if (!currentTerms) return;

  await db
    .update(customers)
    .set({
      tcVersionAccepted: currentTerms.version,
      tcAcceptedAt: new Date(),
      tcIpHash: sha256Hex(ipHash),
      updatedAt: new Date(),
    })
    .where(eq(customers.id, customerId));
}
