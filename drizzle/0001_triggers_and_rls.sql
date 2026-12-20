-- Migration 0001: DB-level triggers (append-only audit log, redemption item count guard) & Row Level Security

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only; UPDATE and DELETE are forbidden';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_log_immutable ON audit_log;
CREATE TRIGGER trg_audit_log_immutable
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_log_mutation();

CREATE OR REPLACE FUNCTION prevent_stamp_event_delete()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'stamp_events is append-only; DELETE is forbidden (use void event)';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_stamp_events_no_delete ON stamp_events;
CREATE TRIGGER trg_stamp_events_no_delete
  BEFORE DELETE ON stamp_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_stamp_event_delete();

CREATE OR REPLACE FUNCTION enforce_redemption_item_count()
RETURNS TRIGGER AS $$
DECLARE
  item_count INTEGER;
BEGIN
  IF NEW.status = 'fulfilled' AND OLD.status <> 'fulfilled' THEN
    SELECT COUNT(*) INTO item_count
    FROM redemption_items
    WHERE redemption_id = NEW.id;

    IF item_count <> NEW.pick_count_required THEN
      RAISE EXCEPTION 'Redemption % requires % distinct items, found %',
        NEW.id, NEW.pick_count_required, item_count;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_redemption_item_count ON redemptions;
CREATE TRIGGER trg_redemption_item_count
  BEFORE UPDATE ON redemptions
  FOR EACH ROW
  EXECUTE FUNCTION enforce_redemption_item_count();

-- Defense-in-depth Row Level Security (deny-all default for public/anon Supabase/PostgREST roles)
ALTER TABLE business ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE users_admin ENABLE ROW LEVEL SECURITY;
ALTER TABLE users_cashier ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE card_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE stamp_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE reward_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE redemption_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE terms_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
