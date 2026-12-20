-- Migration 0002: SRS v2 Upgrade (additive & reversible)
-- Safe data conversions:
--   1. settings.min_bill_amount_paise = ROUND(COALESCE(min_bill_amount, 0) * 100)::integer (default 40000 for new installs)
--   2. settings.welcome_stamp_enabled DEFAULT changed to false (existing rows untouched)
--   3. stamp_events.bill_amount_paise = ROUND(bill_amount * 100)::integer where present
--   4. Adds CMS tables, soft-delete columns, expired archive status, max-10 reward trigger, and RLS deny-all.

-- 1. business additions
ALTER TABLE business
  ADD COLUMN IF NOT EXISTS menu_mode TEXT NOT NULL DEFAULT 'link',
  ADD COLUMN IF NOT EXISTS menu_url TEXT,
  ADD COLUMN IF NOT EXISTS swiggy_url TEXT,
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS contact_email TEXT,
  ADD COLUMN IF NOT EXISTS contact_address TEXT,
  ADD COLUMN IF NOT EXISTS social_links JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS font_heading TEXT NOT NULL DEFAULT 'Georgia',
  ADD COLUMN IF NOT EXISTS font_body TEXT NOT NULL DEFAULT 'Arial',
  ADD COLUMN IF NOT EXISTS border_radius TEXT NOT NULL DEFAULT 'rounded';

ALTER TABLE business DROP CONSTRAINT IF EXISTS chk_business_menu_mode;
ALTER TABLE business
  ADD CONSTRAINT chk_business_menu_mode CHECK (menu_mode IN ('link', 'pdf', 'list'));

-- 2. settings additions & safe conversions
ALTER TABLE settings
  ADD COLUMN IF NOT EXISTS min_bill_amount_paise INTEGER,
  ADD COLUMN IF NOT EXISTS customer_code_type TEXT NOT NULL DEFAULT 'code128',
  ADD COLUMN IF NOT EXISTS cashier_can_search_by_mobile BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mask_mobile_for_cashier BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cashier_undo_window_minutes INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS require_bill_reference BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS new_card_mode TEXT NOT NULL DEFAULT 'customer_requests',
  ADD COLUMN IF NOT EXISTS carry_forward_mode TEXT NOT NULL DEFAULT 'off',
  ADD COLUMN IF NOT EXISTS carry_forward_max INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS show_transaction_history BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS daily_limit_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS redemption_rules_text TEXT,
  ADD COLUMN IF NOT EXISTS currency_symbol TEXT NOT NULL DEFAULT '₹',
  ADD COLUMN IF NOT EXISTS max_bill_amount_paise INTEGER NOT NULL DEFAULT 10000000;

-- Preserve existing configured min_bill_amount values converted to integer paise
UPDATE settings
SET min_bill_amount_paise = ROUND(COALESCE(min_bill_amount, 0) * 100)::integer
WHERE min_bill_amount_paise IS NULL;

ALTER TABLE settings
  ALTER COLUMN min_bill_amount_paise SET DEFAULT 40000,
  ALTER COLUMN min_bill_amount_paise SET NOT NULL;

-- Change DEFAULT only for new installs; existing rows remain untouched
ALTER TABLE settings
  ALTER COLUMN welcome_stamp_enabled SET DEFAULT false;

ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_reward_pick_count_check;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_pick_count;
ALTER TABLE settings
  ADD CONSTRAINT chk_pick_count CHECK (reward_pick_count BETWEEN 1 AND 10);

ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_customer_code_type;
ALTER TABLE settings
  ADD CONSTRAINT chk_customer_code_type CHECK (customer_code_type IN ('code128', 'qr'));

ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_cashier_undo_window;
ALTER TABLE settings
  ADD CONSTRAINT chk_cashier_undo_window CHECK (cashier_undo_window_minutes BETWEEN 0 AND 60);

ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_new_card_mode;
ALTER TABLE settings
  ADD CONSTRAINT chk_new_card_mode CHECK (new_card_mode IN ('customer_requests', 'automatic_on_next_visit'));

ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_carry_forward_mode;
ALTER TABLE settings
  ADD CONSTRAINT chk_carry_forward_mode CHECK (carry_forward_mode IN ('off', 'up_to_n'));

ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_carry_forward_max;
ALTER TABLE settings
  ADD CONSTRAINT chk_carry_forward_max CHECK (carry_forward_max BETWEEN 0 AND 10);

-- 3. users_cashier soft-delete
ALTER TABLE users_cashier
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- 4. card_cycles archived status & carry-forward link
ALTER TABLE card_cycles
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS carried_forward_from_cycle_id UUID REFERENCES card_cycles(id) ON DELETE SET NULL;

ALTER TABLE card_cycles DROP CONSTRAINT IF EXISTS card_cycles_status_check;
ALTER TABLE card_cycles DROP CONSTRAINT IF EXISTS chk_cycle_status;
ALTER TABLE card_cycles
  ADD CONSTRAINT chk_cycle_status CHECK (status IN ('active', 'complete', 'redeemed', 'expired', 'archived'));

-- 5. stamp_events bill paise, reference, balances, rejected attempts & actor snapshot
ALTER TABLE stamp_events
  ADD COLUMN IF NOT EXISTS bill_amount_paise INTEGER,
  ADD COLUMN IF NOT EXISTS bill_reference TEXT,
  ADD COLUMN IF NOT EXISTS previous_balance INTEGER,
  ADD COLUMN IF NOT EXISTS new_balance INTEGER,
  ADD COLUMN IF NOT EXISTS rejected BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reject_reason TEXT,
  ADD COLUMN IF NOT EXISTS actor_name_snapshot TEXT;

UPDATE stamp_events
SET bill_amount_paise = ROUND(bill_amount * 100)::integer
WHERE bill_amount IS NOT NULL AND bill_amount_paise IS NULL;

ALTER TABLE stamp_events DROP CONSTRAINT IF EXISTS stamp_events_type_check;
ALTER TABLE stamp_events DROP CONSTRAINT IF EXISTS chk_event_type;
ALTER TABLE stamp_events
  ADD CONSTRAINT chk_event_type CHECK (
    type IN ('earn', 'welcome', 'adjust', 'adjust_add', 'adjust_remove', 'void', 'expire', 'carry_forward')
  );

DROP INDEX IF EXISTS uniq_one_earn_per_customer_local_date;
CREATE UNIQUE INDEX uniq_one_earn_per_customer_local_date
  ON stamp_events (customer_id, local_date)
  WHERE type = 'earn' AND voided = false AND rejected = false;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_bill_reference_per_business_day
  ON stamp_events (business_id, local_date, bill_reference)
  WHERE bill_reference IS NOT NULL AND rejected = false AND voided = false;

-- 6. DB trigger enforcing max 10 active reward_items per business
CREATE OR REPLACE FUNCTION enforce_max_active_reward_items()
RETURNS TRIGGER AS $$
DECLARE
  active_count INTEGER;
BEGIN
  IF NEW.is_active = true AND NEW.deleted_at IS NULL THEN
    SELECT COUNT(*) INTO active_count
    FROM reward_items
    WHERE business_id = NEW.business_id
      AND is_active = true
      AND deleted_at IS NULL
      AND id <> NEW.id;

    IF active_count >= 10 THEN
      RAISE EXCEPTION 'Maximum 10 active reward items allowed per business';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_reward_items_max_active ON reward_items;
CREATE TRIGGER trg_reward_items_max_active
  BEFORE INSERT OR UPDATE ON reward_items
  FOR EACH ROW
  EXECUTE FUNCTION enforce_max_active_reward_items();

-- 7. Content Management System tables
CREATE TABLE IF NOT EXISTS content_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  group_name TEXT NOT NULL,
  label TEXT NOT NULL,
  help_text TEXT,
  max_length INTEGER NOT NULL DEFAULT 200,
  allowed_vars JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_rich_text BOOLEAN NOT NULL DEFAULT false,
  is_core BOOLEAN NOT NULL DEFAULT false,
  draft_value TEXT NOT NULL,
  published_value TEXT NOT NULL,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uniq_content_entries_business_key UNIQUE (business_id, key)
);
CREATE INDEX IF NOT EXISTS idx_content_entries_business_group ON content_entries (business_id, group_name);

CREATE TABLE IF NOT EXISTS message_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  group_name TEXT NOT NULL,
  label TEXT NOT NULL,
  max_length INTEGER NOT NULL DEFAULT 240,
  allowed_vars JSONB NOT NULL DEFAULT '[]'::jsonb,
  draft_value TEXT NOT NULL,
  published_value TEXT NOT NULL,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uniq_message_catalog_business_key UNIQUE (business_id, key)
);
CREATE INDEX IF NOT EXISTS idx_message_catalog_business_group ON message_catalog (business_id, group_name);

CREATE TABLE IF NOT EXISTS site_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  section_type TEXT NOT NULL,
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_visible BOOLEAN NOT NULL DEFAULT true,
  is_locked BOOLEAN NOT NULL DEFAULT false,
  draft_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  published_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_site_section_type CHECK (
    section_type IN ('hero', 'text', 'image_text', 'steps', 'benefits', 'links', 'faq', 'banner', 'contact')
  )
);
CREATE INDEX IF NOT EXISTS idx_site_sections_business_order ON site_sections (business_id, sort_order);

CREATE TABLE IF NOT EXISTS media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  storage_key TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  alt_text TEXT NOT NULL,
  usage_count INTEGER NOT NULL DEFAULT 0,
  uploaded_by UUID,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_media_assets_business ON media_assets (business_id, created_at);

CREATE TABLE IF NOT EXISTS feature_flags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT,
  draft_enabled BOOLEAN NOT NULL DEFAULT true,
  published_enabled BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uniq_feature_flags_business_key UNIQUE (business_id, key)
);

CREATE TABLE IF NOT EXISTS content_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES business(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  snapshot_json JSONB NOT NULL,
  summary TEXT,
  published_by UUID,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uniq_content_revisions_business_version UNIQUE (business_id, version)
);
CREATE INDEX IF NOT EXISTS idx_content_revisions_business_ver ON content_revisions (business_id, version);

-- Append-only guard for content_revisions
CREATE OR REPLACE FUNCTION prevent_content_revision_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'content_revisions is append-only; UPDATE and DELETE are forbidden';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_content_revisions_immutable ON content_revisions;
CREATE TRIGGER trg_content_revisions_immutable
  BEFORE UPDATE OR DELETE ON content_revisions
  FOR EACH ROW
  EXECUTE FUNCTION prevent_content_revision_mutation();

-- 8. Defense-in-depth Row Level Security on new CMS tables
ALTER TABLE content_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_revisions ENABLE ROW LEVEL SECURITY;
