import { eq } from "drizzle-orm";
import sanitizeHtml from "sanitize-html";
import { hashPassword } from "@/server/auth/password";
import { getEnv } from "@/server/config/env";
import { generateMemberCode, generateOpaqueToken, sha256Hex } from "@/lib/codes/crockford";
import { getDb, closeDb, type AppDatabase } from "./index";
import { seedContentDefaults } from "@/server/services/content-service";
import {
  business,
  cardCycles,
  customers,
  DEFAULT_BRAND_THEME,
  rewardItems,
  settings,
  stampEvents,
  tables,
  termsVersions,
  usersAdmin,
  usersCashier,
} from "./schema";

export function buildDefaultTermsHtml(businessName: string): string {
  return `
<h3>${businessName} Loyalty Program — Terms &amp; Conditions</h3>
<ul>
  <li><strong>Eligibility:</strong> Open to customers registering with a valid mobile number and PIN. One mobile number corresponds to one loyalty card.</li>
  <li><strong>Earning Stamps:</strong> Collect 1 stamp per qualifying visit at the counter. Maximum 1 purchase stamp per calendar day with a 60-minute cooldown between stamps.</li>
  <li><strong>12-Stamp Reward:</strong> Completing 12 stamps unlocks your choice of any 3 distinct items from the 10 active catalog rewards, subject to availability.</li>
  <li><strong>2-Month Expiry:</strong> Stamps expire 2 months after the first stamp of a card cycle. Once 12 stamps are reached, rewards must be claimed within 30 days.</li>
  <li><strong>Program Integrity:</strong> Stamps have no cash value, are non-transferable, and fraudulent or duplicate stamps may be voided by management.</li>
  <li><strong>Google Reviews:</strong> Reviews are completely voluntary and independent; no stamps or rewards are ever offered in exchange for reviews.</li>
  <li><strong>Privacy &amp; Changes:</strong> Your mobile number is used solely for loyalty tracking and retained up to 24 months of inactivity. Management may amend terms with notice.</li>
</ul>
`.trim();
}

const DEFAULT_REWARD_ITEMS = [
  { name: "Signature Adrak Chai", description: "Freshly brewed ginger masala chai", sortOrder: 1 },
  { name: "Kulhad Masala Tea", description: "Traditional spiced tea served in kulhad", sortOrder: 2 },
  { name: "Classic Cold Coffee", description: "Chilled espresso blend with cream", sortOrder: 3 },
  { name: "Iced Peach Lemon Tea", description: "Refreshing house-brewed iced tea", sortOrder: 4 },
  { name: "Butter Bun Maska", description: "Soft toasted bun with salted butter", sortOrder: 5 },
  { name: "Peri-Peri Fries", description: "Crispy golden fries with house spice", sortOrder: 6 },
  { name: "Cheese Garlic Toast", description: "Oven-baked sourdough garlic toast", sortOrder: 7 },
  { name: "Chocolate Brownie Bite", description: "Warm fudge brownie square", sortOrder: 8 },
  { name: "Elaichi Cardamom Chai", description: "Aromatic green cardamom tea", sortOrder: 9 },
  { name: "Belgian Hot Chocolate", description: "Rich steamed cocoa drink", sortOrder: 10 },
];

export async function seedDatabase(db: AppDatabase, options?: { includeDemo?: boolean; adminPassword?: string }) {
  const env = getEnv();
  const existing = await db
    .select({ id: business.id })
    .from(business)
    .where(eq(business.slug, env.seedBusinessSlug))
    .limit(1);

  if (existing.length > 0 && existing[0]) {
    return { businessId: existing[0].id, alreadySeeded: true };
  }

  const [biz] = await db
    .insert(business)
    .values({
      name: env.seedBusinessName,
      slug: env.seedBusinessSlug,
      tagline: "Digital Loyalty System",
      theme: DEFAULT_BRAND_THEME,
      timezone: "Asia/Kolkata",
      defaultCountry: "IN",
      currency: "INR",
      googleReviewUrl: "https://www.google.com/maps",
      dataRetentionMonths: 24,
    })
    .returning();

  if (!biz) throw new Error("Failed to insert business");

  await seedContentDefaults(db, biz.id);

  await db.insert(settings).values({
    businessId: biz.id,
    stampsRequired: 12,
    rewardPickCount: 3,
    expiryMonths: 2,
    claimWindowDays: 30,
    welcomeStampEnabled: false,
    minStampGapMinutes: 60,
    maxStampsPerDay: 1,
    minBillAmount: "400.00",
    minBillAmountPaise: 40000,
    maxBillAmountPaise: 10000000,
    currencySymbol: "₹",
    customerCodeType: "code128",
    cashierCanSearchByMobile: false,
    maskMobileForCashier: false,
    cashierUndoWindowMinutes: 0,
    requireBillReference: false,
    newCardMode: "customer_requests",
    carryForwardMode: "off",
    carryForwardMax: 0,
    showTransactionHistory: true,
    dailyLimitEnabled: true,
    pinLength: 6,
    staffPhoneBlocklist: [],
  });

  const cleanTerms = sanitizeHtml(buildDefaultTermsHtml(biz.name), {
    allowedTags: ["h3", "p", "ul", "ol", "li", "strong", "em", "br"],
    allowedAttributes: {},
  });

  await db.insert(termsVersions).values({
    businessId: biz.id,
    version: 1,
    bodyHtmlSanitized: cleanTerms,
    isMaterialChange: true,
    isCurrent: true,
  });

  await db.insert(rewardItems).values(
    DEFAULT_REWARD_ITEMS.map((item) => ({
      businessId: biz.id,
      name: item.name,
      description: item.description,
      sortOrder: item.sortOrder,
      isActive: true,
    }))
  );

  // Admin account (from env or generated in dev)
  const adminPassword =
    options?.adminPassword ||
    env.seedAdminPassword ||
    (env.isProduction ? "" : "AdminPass!1234");
  if (!adminPassword || adminPassword.length < 12) {
    throw new Error(
      "SEED_ADMIN_PASSWORD (min 12 chars) must be provided to seed the initial admin."
    );
  }

  await db.insert(usersAdmin).values({
    businessId: biz.id,
    name: "Cafe Owner",
    email: env.seedAdminEmail.toLowerCase(),
    passwordHash: await hashPassword(adminPassword),
    mustChangePassword: env.isProduction,
    isActive: true,
  });

  await db.insert(tables).values([
    { businessId: biz.id, label: "Counter Standee", token: generateOpaqueToken(16) },
    { businessId: biz.id, label: "Table 01", token: generateOpaqueToken(16) },
    { businessId: biz.id, label: "Table 02", token: generateOpaqueToken(16) },
  ]);

  const includeDemo = options?.includeDemo ?? env.seedDemoData;
  if (includeDemo) {
    const [cashier] = await db
      .insert(usersCashier)
      .values({
        businessId: biz.id,
        name: "Ravi Counter",
        username: "cashier1",
        passwordHash: await hashPassword("CashierPass!123"),
        isActive: true,
      })
      .returning();

    const demoPinHash = await hashPassword("123456");
    const now = new Date();
    const expires = new Date(now);
    expires.setMonth(expires.getMonth() + 2);

    const [c1] = await db
      .insert(customers)
      .values({
        businessId: biz.id,
        memberCode: generateMemberCode(),
        name: "Aarav Patel",
        phoneE164: "+919876543210",
        pinHash: demoPinHash,
        tcVersionAccepted: 1,
        tcAcceptedAt: now,
        tcIpHash: sha256Hex("127.0.0.1"),
        lifetimeStamps: 12,
      })
      .returning();

    if (c1) {
      const claimExp = new Date(now.getTime() + 30 * 86400_000);
      const [cyc1] = await db
        .insert(cardCycles)
        .values({
          businessId: biz.id,
          customerId: c1.id,
          status: "complete",
          stampsCount: 12,
          stampsRequired: 12,
          startedAt: new Date(now.getTime() - 14 * 86400_000),
          expiresAt: expires,
          completedAt: now,
          claimExpiresAt: claimExp,
        })
        .returning();

      if (cyc1) {
        const aaravEvents = [
          {
            businessId: biz.id,
            customerId: c1.id,
            cycleId: cyc1.id,
            type: "welcome",
            delta: 1,
            actorType: "system",
            actorId: null,
            idempotencyKey: `seed-welcome-${c1.id}`,
            localDate: "2026-11-10",
            reason: "Welcome stamp",
          },
          ...Array.from({ length: 11 }, (_, i) => ({
            businessId: biz.id,
            customerId: c1.id,
            cycleId: cyc1.id,
            type: "earn",
            delta: 1,
            actorType: "cashier",
            actorId: cashier?.id ?? null,
            idempotencyKey: `seed-earn-${c1.id}-${i + 1}`,
            localDate: `2026-11-${String(11 + i).padStart(2, "0")}`,
            reason: "Counter purchase",
          })),
        ];
        await db.insert(stampEvents).values(aaravEvents);
      }
    }

    const [c2] = await db
      .insert(customers)
      .values({
        businessId: biz.id,
        memberCode: generateMemberCode(),
        name: "Diya Shah",
        phoneE164: "+919825012345",
        pinHash: demoPinHash,
        tcVersionAccepted: 1,
        tcAcceptedAt: now,
        tcIpHash: sha256Hex("127.0.0.1"),
        lifetimeStamps: 5,
      })
      .returning();

    if (c2) {
      const [cyc2] = await db
        .insert(cardCycles)
        .values({
          businessId: biz.id,
          customerId: c2.id,
          status: "active",
          stampsCount: 5,
          stampsRequired: 12,
          startedAt: new Date(now.getTime() - 10 * 86400_000),
          expiresAt: expires,
        })
        .returning();

      if (cyc2) {
        const diyaEvents = [
          {
            businessId: biz.id,
            customerId: c2.id,
            cycleId: cyc2.id,
            type: "welcome",
            delta: 1,
            actorType: "system",
            actorId: null,
            idempotencyKey: `seed-welcome-${c2.id}`,
            localDate: "2026-11-20",
            reason: "Welcome stamp",
          },
          ...Array.from({ length: 4 }, (_, i) => ({
            businessId: biz.id,
            customerId: c2.id,
            cycleId: cyc2.id,
            type: "earn",
            delta: 1,
            actorType: "cashier",
            actorId: cashier?.id ?? null,
            idempotencyKey: `seed-earn-${c2.id}-${i + 1}`,
            localDate: `2026-11-${String(21 + i).padStart(2, "0")}`,
            reason: "Counter purchase",
          })),
        ];
        await db.insert(stampEvents).values(diyaEvents);
      }
    }
  }

  return { businessId: biz.id, alreadySeeded: false };
}

async function main() {
  const db = getDb();
  const res = await seedDatabase(db);
  console.log("Seed completed:", res);
  await closeDb();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
