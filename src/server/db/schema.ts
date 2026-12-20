import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export interface BrandTheme {
  bg: string;
  cream: string;
  sand: string;
  brown: string;
  brownLight: string;
  caramel: string;
  gold: string;
  text: string;
  muted: string;
  line: string;
  green: string;
}

export const DEFAULT_BRAND_THEME: BrandTheme = {
  bg: "#f7f1e8",
  cream: "#fffaf2",
  sand: "#eee3d5",
  brown: "#38251d",
  brownLight: "#684a39",
  caramel: "#c58b55",
  gold: "#e8c99d",
  text: "#34251e",
  muted: "#6b594f",
  line: "#e8ddd0",
  green: "#577b57",
};

export const business = pgTable("business", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  tagline: text("tagline").notNull().default("Digital Loyalty Card"),
  logoUrl: text("logo_url"),
  theme: jsonb("theme").$type<BrandTheme>().notNull().default(DEFAULT_BRAND_THEME),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  defaultCountry: text("default_country").notNull().default("IN"),
  currency: text("currency").notNull().default("INR"),
  googleReviewUrl: text("google_review_url").notNull().default("https://www.google.com/maps"),
  announcement: text("announcement"),
  dataRetentionMonths: integer("data_retention_months").notNull().default(24),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const settings = pgTable(
  "settings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .unique()
      .references(() => business.id, { onDelete: "cascade" }),
    stampsRequired: integer("stamps_required").notNull().default(12),
    rewardPickCount: integer("reward_pick_count").notNull().default(3),
    expiryMonths: integer("expiry_months").notNull().default(2),
    claimWindowDays: integer("claim_window_days").notNull().default(30),
    welcomeStampEnabled: boolean("welcome_stamp_enabled").notNull().default(true),
    minStampGapMinutes: integer("min_stamp_gap_minutes").notNull().default(60),
    maxStampsPerDay: integer("max_stamps_per_day").notNull().default(1),
    minBillAmount: numeric("min_bill_amount", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    pinLength: integer("pin_length").notNull().default(6),
    staffPhoneBlocklist: jsonb("staff_phone_blocklist").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check("chk_stamps_required", sql`${t.stampsRequired} BETWEEN 6 AND 20`),
    check("chk_pick_count", sql`${t.rewardPickCount} BETWEEN 1 AND 5`),
    check("chk_pin_length", sql`${t.pinLength} IN (4, 6)`),
  ]
);

export const usersAdmin = pgTable(
  "users_admin",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    totpSecretEncrypted: text("totp_secret_encrypted"),
    totpEnabled: boolean("totp_enabled").notNull().default(false),
    recoveryCodesHashes: jsonb("recovery_codes_hashes").$type<string[]>().notNull().default([]),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_users_admin_business").on(t.businessId)]
);

export const usersCashier = pgTable(
  "users_cashier",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    username: text("username").notNull(),
    passwordHash: text("password_hash").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("uniq_cashier_business_username").on(t.businessId, t.username)]
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    memberCode: text("member_code").notNull().unique(),
    name: text("name").notNull(),
    phoneE164: text("phone_e164").notNull(),
    pinHash: text("pin_hash").notNull(),
    status: text("status").notNull().default("active"),
    tcVersionAccepted: integer("tc_version_accepted").notNull().default(1),
    tcAcceptedAt: timestamp("tc_accepted_at", { withTimezone: true }),
    tcIpHash: text("tc_ip_hash"),
    notes: text("notes"),
    lifetimeStamps: integer("lifetime_stamps").notNull().default(0),
    createdBy: text("created_by").notNull().default("self"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_customers_business_phone").on(t.businessId, t.phoneE164),
    check("chk_customer_status", sql`${t.status} IN ('active', 'blocked', 'deleted')`),
    index("idx_customers_member_code").on(t.memberCode),
    index("idx_customers_phone").on(t.phoneE164),
  ]
);

export const tables = pgTable(
  "tables",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    token: text("token").notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_tables_business").on(t.businessId)]
);

export const cardCycles = pgTable(
  "card_cycles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("active"),
    stampsCount: integer("stamps_count").notNull().default(0),
    stampsRequired: integer("stamps_required").notNull().default(12),
    startedAt: timestamp("started_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    claimExpiresAt: timestamp("claim_expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      "chk_cycle_status",
      sql`${t.status} IN ('active', 'complete', 'redeemed', 'expired')`
    ),
    check("chk_stamps_bounds", sql`${t.stampsCount} >= 0 AND ${t.stampsCount} <= ${t.stampsRequired}`),
    uniqueIndex("uniq_one_open_cycle_per_customer")
      .on(t.customerId)
      .where(sql`${t.status} IN ('active', 'complete')`),
    index("idx_cycles_status_expires").on(t.status, t.expiresAt),
    index("idx_cycles_customer").on(t.customerId, t.createdAt),
  ]
);

export const stampEvents = pgTable(
  "stamp_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cardCycles.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    delta: integer("delta").notNull(),
    actorType: text("actor_type").notNull(),
    actorId: uuid("actor_id"),
    tableId: uuid("table_id").references(() => tables.id, { onDelete: "set null" }),
    billAmount: numeric("bill_amount", { precision: 10, scale: 2 }),
    reason: text("reason"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    localDate: text("local_date").notNull(),
    voided: boolean("voided").notNull().default(false),
    voidedByEventId: uuid("voided_by_event_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check("chk_event_type", sql`${t.type} IN ('earn', 'welcome', 'void', 'adjust', 'expire')`),
    check(
      "chk_actor_type",
      sql`${t.actorType} IN ('customer', 'cashier', 'admin', 'system')`
    ),
    uniqueIndex("uniq_one_earn_per_customer_local_date")
      .on(t.customerId, t.localDate)
      .where(sql`${t.type} = 'earn' AND ${t.voided} = false`),
    index("idx_stamp_events_customer_created").on(t.customerId, t.createdAt),
    index("idx_stamp_events_cycle").on(t.cycleId),
    index("idx_stamp_events_business_date").on(t.businessId, t.localDate),
  ]
);

export const rewardItems = pgTable(
  "reward_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    imageUrl: text("image_url"),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_reward_items_business").on(t.businessId, t.isActive, t.sortOrder)]
);

export const redemptions = pgTable(
  "redemptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => cardCycles.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"),
    redeemCode: text("redeem_code").notNull().unique(),
    pickCountRequired: integer("pick_count_required").notNull().default(3),
    fulfilledByType: text("fulfilled_by_type"),
    fulfilledById: uuid("fulfilled_by_id"),
    fulfilledAt: timestamp("fulfilled_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      "chk_redemption_status",
      sql`${t.status} IN ('pending', 'fulfilled', 'cancelled', 'expired')`
    ),
    uniqueIndex("uniq_one_pending_redemption_per_cycle")
      .on(t.cycleId)
      .where(sql`${t.status} = 'pending'`),
    index("idx_redemptions_status_expires").on(t.status, t.expiresAt),
    index("idx_redemptions_customer").on(t.customerId, t.createdAt),
  ]
);

export const redemptionItems = pgTable(
  "redemption_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    redemptionId: uuid("redemption_id")
      .notNull()
      .references(() => redemptions.id, { onDelete: "cascade" }),
    rewardItemId: uuid("reward_item_id")
      .notNull()
      .references(() => rewardItems.id, { onDelete: "restrict" }),
    itemNameSnapshot: text("item_name_snapshot").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_redemption_distinct_item").on(t.redemptionId, t.rewardItemId),
    index("idx_redemption_items_redemption").on(t.redemptionId),
  ]
);

export const termsVersions = pgTable(
  "terms_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    bodyHtmlSanitized: text("body_html_sanitized").notNull(),
    isMaterialChange: boolean("is_material_change").notNull().default(true),
    isCurrent: boolean("is_current").notNull().default(true),
    publishedAt: timestamp("published_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_terms_business_version").on(t.businessId, t.version),
    uniqueIndex("uniq_terms_one_current")
      .on(t.businessId)
      .where(sql`${t.isCurrent} = true`),
  ]
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    userId: uuid("user_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    csrfTokenHash: text("csrf_token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    ipHash: text("ip_hash"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check("chk_session_role", sql`${t.role} IN ('customer', 'cashier', 'admin')`),
    index("idx_sessions_user").on(t.role, t.userId),
    index("idx_sessions_expires").on(t.expiresAt),
  ]
);

export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    role: text("role").notNull(),
    identifierHash: text("identifier_hash").notNull(),
    ipHash: text("ip_hash").notNull(),
    failedCount: integer("failed_count").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_login_attempt_key").on(t.role, t.identifierHash, t.ipHash),
  ]
);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id"),
    role: text("role").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    beforeJson: jsonb("before_json"),
    afterJson: jsonb("after_json"),
    ipHash: text("ip_hash"),
    at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_audit_business_at").on(t.businessId, t.at),
    index("idx_audit_entity").on(t.entityType, t.entityId),
  ]
);
