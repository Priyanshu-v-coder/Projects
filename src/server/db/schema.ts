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
  menuMode: text("menu_mode").notNull().default("link"),
  menuUrl: text("menu_url"),
  swiggyUrl: text("swiggy_url"),
  contactPhone: text("contact_phone"),
  contactEmail: text("contact_email"),
  contactAddress: text("contact_address"),
  socialLinks: jsonb("social_links").$type<Record<string, string>>().notNull().default({}),
  fontHeading: text("font_heading").notNull().default("Georgia"),
  fontBody: text("font_body").notNull().default("Arial"),
  borderRadius: text("border_radius").notNull().default("rounded"),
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
    welcomeStampEnabled: boolean("welcome_stamp_enabled").notNull().default(false),
    minStampGapMinutes: integer("min_stamp_gap_minutes").notNull().default(60),
    maxStampsPerDay: integer("max_stamps_per_day").notNull().default(1),
    minBillAmount: numeric("min_bill_amount", { precision: 10, scale: 2 })
      .notNull()
      .default("0"),
    minBillAmountPaise: integer("min_bill_amount_paise").notNull().default(40000),
    maxBillAmountPaise: integer("max_bill_amount_paise").notNull().default(10000000),
    currencySymbol: text("currency_symbol").notNull().default("₹"),
    customerCodeType: text("customer_code_type").notNull().default("code128"),
    cashierCanSearchByMobile: boolean("cashier_can_search_by_mobile").notNull().default(false),
    maskMobileForCashier: boolean("mask_mobile_for_cashier").notNull().default(false),
    cashierUndoWindowMinutes: integer("cashier_undo_window_minutes").notNull().default(0),
    requireBillReference: boolean("require_bill_reference").notNull().default(false),
    newCardMode: text("new_card_mode").notNull().default("customer_requests"),
    carryForwardMode: text("carry_forward_mode").notNull().default("off"),
    carryForwardMax: integer("carry_forward_max").notNull().default(0),
    showTransactionHistory: boolean("show_transaction_history").notNull().default(true),
    dailyLimitEnabled: boolean("daily_limit_enabled").notNull().default(true),
    redemptionRulesText: text("redemption_rules_text"),
    pinLength: integer("pin_length").notNull().default(6),
    staffPhoneBlocklist: jsonb("staff_phone_blocklist").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check("chk_stamps_required", sql`${t.stampsRequired} BETWEEN 6 AND 20`),
    check("chk_pick_count", sql`${t.rewardPickCount} BETWEEN 1 AND 10`),
    check("chk_pin_length", sql`${t.pinLength} IN (4, 6)`),
    check("chk_customer_code_type", sql`${t.customerCodeType} IN ('code128', 'qr')`),
    check("chk_cashier_undo_window", sql`${t.cashierUndoWindowMinutes} BETWEEN 0 AND 60`),
    check("chk_new_card_mode", sql`${t.newCardMode} IN ('customer_requests', 'automatic_on_next_visit')`),
    check("chk_carry_forward_mode", sql`${t.carryForwardMode} IN ('off', 'up_to_n')`),
    check("chk_carry_forward_max", sql`${t.carryForwardMax} BETWEEN 0 AND 10`),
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
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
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
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    carriedForwardFromCycleId: uuid("carried_forward_from_cycle_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      "chk_cycle_status",
      sql`${t.status} IN ('active', 'complete', 'redeemed', 'expired', 'archived')`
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
    billAmountPaise: integer("bill_amount_paise"),
    billReference: text("bill_reference"),
    previousBalance: integer("previous_balance"),
    newBalance: integer("new_balance"),
    rejected: boolean("rejected").notNull().default(false),
    rejectReason: text("reject_reason"),
    dailyLimitEnforced: boolean("daily_limit_enforced").notNull().default(true),
    actorNameSnapshot: text("actor_name_snapshot"),
    reason: text("reason"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    localDate: text("local_date").notNull(),
    voided: boolean("voided").notNull().default(false),
    voidedByEventId: uuid("voided_by_event_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      "chk_event_type",
      sql`${t.type} IN ('earn', 'welcome', 'adjust', 'adjust_add', 'adjust_remove', 'void', 'expire', 'carry_forward')`
    ),
    check(
      "chk_actor_type",
      sql`${t.actorType} IN ('customer', 'cashier', 'admin', 'system')`
    ),
    uniqueIndex("uniq_one_earn_per_customer_local_date")
      .on(t.customerId, t.localDate)
      .where(
        sql`${t.type} = 'earn' AND ${t.actorType} = 'cashier' AND ${t.voided} = false AND ${t.rejected} = false AND ${t.dailyLimitEnforced} = true`
      ),
    uniqueIndex("uniq_bill_reference_per_business_day")
      .on(t.businessId, t.localDate, t.billReference)
      .where(sql`${t.billReference} IS NOT NULL AND ${t.rejected} = false AND ${t.voided} = false`),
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

// ============================================================
// Content Management System (CMS) Tables — SRS v2 Phase 1
// ============================================================

export const contentEntries = pgTable(
  "content_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    groupName: text("group_name").notNull(),
    label: text("label").notNull(),
    helpText: text("help_text"),
    maxLength: integer("max_length").notNull().default(200),
    allowedVars: jsonb("allowed_vars").$type<string[]>().notNull().default([]),
    isRichText: boolean("is_rich_text").notNull().default(false),
    isCore: boolean("is_core").notNull().default(false),
    draftValue: text("draft_value").notNull(),
    publishedValue: text("published_value").notNull(),
    updatedBy: uuid("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_content_entries_business_key").on(t.businessId, t.key),
    index("idx_content_entries_business_group").on(t.businessId, t.groupName),
  ]
);

export const messageCatalog = pgTable(
  "message_catalog",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    groupName: text("group_name").notNull(),
    label: text("label").notNull(),
    maxLength: integer("max_length").notNull().default(240),
    allowedVars: jsonb("allowed_vars").$type<string[]>().notNull().default([]),
    draftValue: text("draft_value").notNull(),
    publishedValue: text("published_value").notNull(),
    updatedBy: uuid("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_message_catalog_business_key").on(t.businessId, t.key),
    index("idx_message_catalog_business_group").on(t.businessId, t.groupName),
  ]
);

export const siteSections = pgTable(
  "site_sections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    sectionType: text("section_type").notNull(),
    title: text("title").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isVisible: boolean("is_visible").notNull().default(true),
    isLocked: boolean("is_locked").notNull().default(false),
    draftConfig: jsonb("draft_config").$type<Record<string, unknown>>().notNull().default({}),
    publishedConfig: jsonb("published_config").$type<Record<string, unknown>>().notNull().default({}),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check(
      "chk_site_section_type",
      sql`${t.sectionType} IN ('hero', 'text', 'image_text', 'steps', 'benefits', 'links', 'faq', 'banner', 'contact')`
    ),
    index("idx_site_sections_business_order").on(t.businessId, t.sortOrder),
  ]
);

export const mediaAssets = pgTable(
  "media_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull().unique(),
    url: text("url").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    altText: text("alt_text").notNull(),
    usageCount: integer("usage_count").notNull().default(0),
    uploadedBy: uuid("uploaded_by"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_media_assets_business").on(t.businessId, t.createdAt)]
);

export const featureFlags = pgTable(
  "feature_flags",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    label: text("label").notNull(),
    description: text("description"),
    draftEnabled: boolean("draft_enabled").notNull().default(true),
    publishedEnabled: boolean("published_enabled").notNull().default(true),
    updatedBy: uuid("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("uniq_feature_flags_business_key").on(t.businessId, t.key)]
);

export const contentRevisions = pgTable(
  "content_revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    businessId: uuid("business_id")
      .notNull()
      .references(() => business.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    snapshotJson: jsonb("snapshot_json").$type<Record<string, unknown>>().notNull(),
    summary: text("summary"),
    publishedBy: uuid("published_by"),
    publishedAt: timestamp("published_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uniq_content_revisions_business_version").on(t.businessId, t.version),
    index("idx_content_revisions_business_ver").on(t.businessId, t.version),
  ]
);
