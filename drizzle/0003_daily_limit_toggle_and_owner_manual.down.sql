-- Down migration for 0003_daily_limit_toggle_and_owner_manual.sql

DROP INDEX IF EXISTS uniq_one_earn_per_customer_local_date;
CREATE UNIQUE INDEX uniq_one_earn_per_customer_local_date
  ON stamp_events (customer_id, local_date)
  WHERE type = 'earn' AND voided = false AND rejected = false;

ALTER TABLE stamp_events
  DROP COLUMN IF EXISTS daily_limit_enforced;
