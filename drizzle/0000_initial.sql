-- Migration 0000: Initial PostgreSQL Schema for Digital Stamp-Card Loyalty System
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS business (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  tagline TEXT NOT NULL DEFAULT 'Digital Loyalty Card',
  logo_url TEXT,
  theme JSONB NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  default_country TEXT NOT NULL DEFAULT 'IN',
  currency TEXT NOT NULL DEFAULT 'INR',
  google_review_url TEXT NOT NULL DEFAULT 'https://www.google.com/maps',
  announcement TEXT,
  data_retention_months INTEGER NOT NULL DEFAULT 24,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL UNIQUE REFERENCES business(id) ON DELETE CASCADE,
  stamps_required INTEGER NOT NULL DEFAULT 12 CHECK (stamps_required BETWEEN 6 AND 20),
  reward_pick_count INTEGER NOT NULL DEFAULT 3 CHECK (reward_pick_count BETWEEN 1 AND 5),
  expiry_months INTEGER NOT NULL DEFAULT 2 CHECK (expiry_months BETWEEN 1 AND 24),
  claim_window_days INTEGER NOT NULL DEFAULT 30 CHECK (claim_window_days BETWEEN 1 AND 365),
  welcome_stamp_enabled BOOLEAN NOT NULL DEFAULT true,
  min_stamp_gap_minutes INTEGER NOT NULL DEFAULT 60 CHECK (min_stamp_gap_minutes >= 0),
  max_stamps_per_day INTEGER NOT NULL DEFAULT 1 CHECK (max_stamps_per_day >= 1),
  min_bill_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  pin_length INTEGER NOT NULL DEFAULT 6 CHECK (pin_length IN (4, 6)),
  staff_phone_blocklist JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users_admin (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  totp_secret_encrypted TEXT,
  totp_enabled BOOLEAN NOT NULL DEFAULT false,
  recovery_codes_hashes JSONB NOT NULL DEFAULT '[]'::jsonb,
  must_change_password BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_users_admin_business ON users_admin (business_id);

CREATE TABLE IF NOT EXISTS users_cashier (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  username TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_cashier_business_username ON users_cashier (business_id, username);

CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  member_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked', 'deleted')),
  tc_version_accepted INTEGER NOT NULL DEFAULT 1,
  tc_accepted_at TIMESTAMPTZ,
  tc_ip_hash TEXT,
  notes TEXT,
  lifetime_stamps INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT 'self',
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_customers_business_phone ON customers (business_id, phone_e164);
CREATE INDEX IF NOT EXISTS idx_customers_member_code ON customers (member_code);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers (phone_e164);

CREATE TABLE IF NOT EXISTS tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tables_business ON tables (business_id);

CREATE TABLE IF NOT EXISTS card_cycles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'complete', 'redeemed', 'expired')),
  stamps_count INTEGER NOT NULL DEFAULT 0 CHECK (stamps_count >= 0 AND stamps_count <= stamps_required),
  stamps_required INTEGER NOT NULL DEFAULT 12,
  started_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  claim_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_one_open_cycle_per_customer
  ON card_cycles (customer_id) WHERE status IN ('active', 'complete');
CREATE INDEX IF NOT EXISTS idx_cycles_status_expires ON card_cycles (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_cycles_customer ON card_cycles (customer_id, created_at);

CREATE TABLE IF NOT EXISTS stamp_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  cycle_id UUID NOT NULL REFERENCES card_cycles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('earn', 'welcome', 'void', 'adjust', 'expire')),
  delta INTEGER NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('customer', 'cashier', 'admin', 'system')),
  actor_id UUID,
  table_id UUID REFERENCES tables(id) ON DELETE SET NULL,
  bill_amount NUMERIC(10, 2),
  reason TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  local_date TEXT NOT NULL,
  voided BOOLEAN NOT NULL DEFAULT false,
  voided_by_event_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_one_earn_per_customer_local_date
  ON stamp_events (customer_id, local_date) WHERE type = 'earn' AND voided = false;
CREATE INDEX IF NOT EXISTS idx_stamp_events_customer_created ON stamp_events (customer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_stamp_events_cycle ON stamp_events (cycle_id);
CREATE INDEX IF NOT EXISTS idx_stamp_events_business_date ON stamp_events (business_id, local_date);

CREATE TABLE IF NOT EXISTS reward_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  image_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reward_items_business ON reward_items (business_id, is_active, sort_order);

CREATE TABLE IF NOT EXISTS redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  cycle_id UUID NOT NULL REFERENCES card_cycles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'fulfilled', 'cancelled', 'expired')),
  redeem_code TEXT NOT NULL UNIQUE,
  pick_count_required INTEGER NOT NULL DEFAULT 3,
  fulfilled_by_type TEXT,
  fulfilled_by_id UUID,
  fulfilled_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_one_pending_redemption_per_cycle
  ON redemptions (cycle_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_redemptions_status_expires ON redemptions (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_redemptions_customer ON redemptions (customer_id, created_at);

CREATE TABLE IF NOT EXISTS redemption_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  redemption_id UUID NOT NULL REFERENCES redemptions(id) ON DELETE CASCADE,
  reward_item_id UUID NOT NULL REFERENCES reward_items(id) ON DELETE RESTRICT,
  item_name_snapshot TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_redemption_distinct_item ON redemption_items (redemption_id, reward_item_id);
CREATE INDEX IF NOT EXISTS idx_redemption_items_redemption ON redemption_items (redemption_id);

CREATE TABLE IF NOT EXISTS terms_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  body_html_sanitized TEXT NOT NULL,
  is_material_change BOOLEAN NOT NULL DEFAULT true,
  is_current BOOLEAN NOT NULL DEFAULT true,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_terms_business_version ON terms_versions (business_id, version);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_terms_one_current ON terms_versions (business_id) WHERE is_current = true;

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('customer', 'cashier', 'admin')),
  user_id UUID NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip_hash TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (role, user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS login_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role TEXT NOT NULL,
  identifier_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_login_attempt_key ON login_attempts (role, identifier_hash, ip_hash);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  actor_id UUID,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  before_json JSONB,
  after_json JSONB,
  ip_hash TEXT,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_business_at ON audit_log (business_id, at);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log (entity_type, entity_id);
