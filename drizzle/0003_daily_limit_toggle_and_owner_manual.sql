-- Migration 0003: Daily-limit toggle & owner manual stamps bypass daily unique index

ALTER TABLE stamp_events
  ADD COLUMN IF NOT EXISTS daily_limit_enforced BOOLEAN NOT NULL DEFAULT true;

-- Backfill existing owner/admin manual stamps so they do not occupy the cashier daily slot
UPDATE stamp_events
SET daily_limit_enforced = false
WHERE actor_type = 'admin';

DROP INDEX IF EXISTS uniq_one_earn_per_customer_local_date;
CREATE UNIQUE INDEX uniq_one_earn_per_customer_local_date
  ON stamp_events (customer_id, local_date)
  WHERE type = 'earn'
    AND actor_type = 'cashier'
    AND voided = false
    AND rejected = false
    AND daily_limit_enforced = true;
