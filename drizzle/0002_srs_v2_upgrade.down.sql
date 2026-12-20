-- Down migration for 0002_srs_v2_upgrade.sql (reversible rollback)

DROP TRIGGER IF EXISTS trg_content_revisions_immutable ON content_revisions;
DROP FUNCTION IF EXISTS prevent_content_revision_mutation();

DROP TABLE IF EXISTS content_revisions;
DROP TABLE IF EXISTS feature_flags;
DROP TABLE IF EXISTS media_assets;
DROP TABLE IF EXISTS site_sections;
DROP TABLE IF EXISTS message_catalog;
DROP TABLE IF EXISTS content_entries;

DROP TRIGGER IF EXISTS trg_reward_items_max_active ON reward_items;
DROP FUNCTION IF EXISTS enforce_max_active_reward_items();

DROP INDEX IF EXISTS uniq_bill_reference_per_business_day;
DROP INDEX IF EXISTS uniq_one_earn_per_customer_local_date;
CREATE UNIQUE INDEX uniq_one_earn_per_customer_local_date
  ON stamp_events (customer_id, local_date)
  WHERE type = 'earn' AND voided = false;

ALTER TABLE stamp_events DROP CONSTRAINT IF EXISTS chk_event_type;
ALTER TABLE stamp_events
  ADD CONSTRAINT chk_event_type CHECK (type IN ('earn', 'welcome', 'void', 'adjust', 'expire'));

-- Sync numeric bill_amount back from paise before dropping integer column
UPDATE stamp_events
SET bill_amount = (bill_amount_paise::numeric / 100)
WHERE bill_amount IS NULL AND bill_amount_paise IS NOT NULL;

ALTER TABLE stamp_events
  DROP COLUMN IF EXISTS actor_name_snapshot,
  DROP COLUMN IF EXISTS reject_reason,
  DROP COLUMN IF EXISTS rejected,
  DROP COLUMN IF EXISTS new_balance,
  DROP COLUMN IF EXISTS previous_balance,
  DROP COLUMN IF EXISTS bill_reference,
  DROP COLUMN IF EXISTS bill_amount_paise;

ALTER TABLE card_cycles DROP CONSTRAINT IF EXISTS chk_cycle_status;
UPDATE card_cycles SET status = 'expired' WHERE status = 'archived';
ALTER TABLE card_cycles
  ADD CONSTRAINT chk_cycle_status CHECK (status IN ('active', 'complete', 'redeemed', 'expired'));
ALTER TABLE card_cycles
  DROP COLUMN IF EXISTS carried_forward_from_cycle_id,
  DROP COLUMN IF EXISTS archived_at;

ALTER TABLE users_cashier
  DROP COLUMN IF EXISTS deleted_at;

-- Sync numeric min_bill_amount back from paise before dropping integer column
UPDATE settings
SET min_bill_amount = (min_bill_amount_paise::numeric / 100)
WHERE min_bill_amount_paise IS NOT NULL;

ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_carry_forward_max;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_carry_forward_mode;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_new_card_mode;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_cashier_undo_window;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_customer_code_type;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS chk_pick_count;
ALTER TABLE settings
  ADD CONSTRAINT chk_pick_count CHECK (reward_pick_count BETWEEN 1 AND 5);

ALTER TABLE settings
  ALTER COLUMN welcome_stamp_enabled SET DEFAULT true;

ALTER TABLE settings
  DROP COLUMN IF EXISTS max_bill_amount_paise,
  DROP COLUMN IF EXISTS currency_symbol,
  DROP COLUMN IF EXISTS redemption_rules_text,
  DROP COLUMN IF EXISTS daily_limit_enabled,
  DROP COLUMN IF EXISTS show_transaction_history,
  DROP COLUMN IF EXISTS carry_forward_max,
  DROP COLUMN IF EXISTS carry_forward_mode,
  DROP COLUMN IF EXISTS new_card_mode,
  DROP COLUMN IF EXISTS require_bill_reference,
  DROP COLUMN IF EXISTS cashier_undo_window_minutes,
  DROP COLUMN IF EXISTS mask_mobile_for_cashier,
  DROP COLUMN IF EXISTS cashier_can_search_by_mobile,
  DROP COLUMN IF EXISTS customer_code_type,
  DROP COLUMN IF EXISTS min_bill_amount_paise;

ALTER TABLE business DROP CONSTRAINT IF EXISTS chk_business_menu_mode;
ALTER TABLE business
  DROP COLUMN IF EXISTS border_radius,
  DROP COLUMN IF EXISTS font_body,
  DROP COLUMN IF EXISTS font_heading,
  DROP COLUMN IF EXISTS social_links,
  DROP COLUMN IF EXISTS contact_address,
  DROP COLUMN IF EXISTS contact_email,
  DROP COLUMN IF EXISTS contact_phone,
  DROP COLUMN IF EXISTS swiggy_url,
  DROP COLUMN IF EXISTS menu_url,
  DROP COLUMN IF EXISTS menu_mode;
