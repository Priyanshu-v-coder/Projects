import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

describe("Phase 1 Migration: 0002_srs_v2_upgrade (additive, zero data loss, reversible)", () => {
  it("migrates a populated v2 database with zero data loss, converts paise, preserves welcome_stamp, enforces triggers, and reverses cleanly", async () => {
    const drizzleDir = path.join(process.cwd(), "drizzle");
    const stripExt = (s: string) =>
      s.replace(/CREATE EXTENSION IF NOT EXISTS pgcrypto;/gi, "");

    const sql0 = stripExt(fs.readFileSync(path.join(drizzleDir, "0000_initial.sql"), "utf8"));
    const sql1 = stripExt(fs.readFileSync(path.join(drizzleDir, "0001_triggers_and_rls.sql"), "utf8"));
    const sql2Up = fs.readFileSync(path.join(drizzleDir, "0002_srs_v2_upgrade.sql"), "utf8");
    const sql2Down = fs.readFileSync(path.join(drizzleDir, "0002_srs_v2_upgrade.down.sql"), "utf8");

    const pg = new PGlite();
    try {
      await pg.exec(sql0);
      await pg.exec(sql1);

      // Seed a populated v2 baseline business
      const bizRes = await pg.query<{ id: string }>(
        `INSERT INTO business (name, slug, theme) VALUES ('Baseline Cafe', 'baseline-cafe', '{}'::jsonb) RETURNING id`
      );
      const bizId = bizRes.rows[0]!.id;

      await pg.query(
        `INSERT INTO settings (business_id, welcome_stamp_enabled, min_bill_amount) VALUES ($1, true, 150.50)`,
        [bizId]
      );

      const custRes = await pg.query<{ id: string }>(
        `INSERT INTO customers (business_id, member_code, name, phone_e164, pin_hash)
         VALUES ($1, 'BASE123456', 'Existing Guest', '+919800000001', 'hash') RETURNING id`,
        [bizId]
      );
      const custId = custRes.rows[0]!.id;

      const cycleRes = await pg.query<{ id: string }>(
        `INSERT INTO card_cycles (business_id, customer_id, status, stamps_count, stamps_required)
         VALUES ($1, $2, 'active', 2, 12) RETURNING id`,
        [bizId, custId]
      );
      const cycleId = cycleRes.rows[0]!.id;

      await pg.query(
        `INSERT INTO stamp_events (business_id, customer_id, cycle_id, type, delta, actor_type, bill_amount, idempotency_key, local_date)
         VALUES ($1, $2, $3, 'earn', 1, 'cashier', 420.75, 'idem-base-1', '2026-12-01')`,
        [bizId, custId, cycleId]
      );

      for (let i = 1; i <= 10; i++) {
        await pg.query(
          `INSERT INTO reward_items (business_id, name, sort_order, is_active)
           VALUES ($1, $2, $3, true)`,
          [bizId, `Reward ${i}`, i]
        );
      }

      // Apply UP migration 0002
      await pg.exec(sql2Up);

      // Existing settings preserved & min_bill_amount converted to integer paise
      const setRes = await pg.query<{
        welcome_stamp_enabled: boolean;
        min_bill_amount_paise: number;
        customer_code_type: string;
        cashier_can_search_by_mobile: boolean;
        mask_mobile_for_cashier: boolean;
        cashier_undo_window_minutes: number;
        new_card_mode: string;
        carry_forward_mode: string;
      }>(`SELECT * FROM settings WHERE business_id = $1`, [bizId]);
      expect(setRes.rows[0]?.welcome_stamp_enabled).toBe(true);
      expect(setRes.rows[0]?.min_bill_amount_paise).toBe(15050);
      expect(setRes.rows[0]?.customer_code_type).toBe("code128");
      expect(setRes.rows[0]?.cashier_can_search_by_mobile).toBe(false);
      expect(setRes.rows[0]?.mask_mobile_for_cashier).toBe(false);
      expect(setRes.rows[0]?.cashier_undo_window_minutes).toBe(0);
      expect(setRes.rows[0]?.new_card_mode).toBe("customer_requests");
      expect(setRes.rows[0]?.carry_forward_mode).toBe("off");

      // New install defaults changed cleanly
      const biz2Res = await pg.query<{ id: string }>(
        `INSERT INTO business (name, slug, theme) VALUES ('New Cafe', 'new-cafe', '{}'::jsonb) RETURNING id`
      );
      const biz2Id = biz2Res.rows[0]!.id;
      await pg.query(`INSERT INTO settings (business_id) VALUES ($1)`, [biz2Id]);
      const set2Res = await pg.query<{
        welcome_stamp_enabled: boolean;
        min_bill_amount_paise: number;
      }>(`SELECT welcome_stamp_enabled, min_bill_amount_paise FROM settings WHERE business_id = $1`, [biz2Id]);
      expect(set2Res.rows[0]?.welcome_stamp_enabled).toBe(false);
      expect(set2Res.rows[0]?.min_bill_amount_paise).toBe(40000);

      // Existing stamp event preserved & paise converted
      const evRes = await pg.query<{ bill_amount_paise: number; rejected: boolean }>(
        `SELECT bill_amount_paise, rejected FROM stamp_events WHERE idempotency_key = 'idem-base-1'`
      );
      expect(evRes.rows[0]?.bill_amount_paise).toBe(42075);
      expect(evRes.rows[0]?.rejected).toBe(false);

      // Zero data loss across customers & rewards
      const cCount = await pg.query<{ c: string }>(`SELECT count(*)::text AS c FROM customers`);
      expect(cCount.rows[0]?.c).toBe("1");
      const rCount = await pg.query<{ c: string }>(`SELECT count(*)::text AS c FROM reward_items`);
      expect(rCount.rows[0]?.c).toBe("10");

      // Trigger blocks 11th active reward item
      await expect(
        pg.query(
          `INSERT INTO reward_items (business_id, name, sort_order, is_active) VALUES ($1, 'Reward 11', 11, true)`,
          [bizId]
        )
      ).rejects.toThrow(/Maximum 10 active reward items/i);

      // New CMS tables exist & content_revisions is append-only
      await pg.query(
        `INSERT INTO content_revisions (business_id, version, snapshot_json, summary)
         VALUES ($1, 1, '{"ok":true}'::jsonb, 'Initial')`,
        [bizId]
      );
      await expect(
        pg.query(`UPDATE content_revisions SET summary = 'Tampered' WHERE version = 1`)
      ).rejects.toThrow(/append-only/i);
      await expect(
        pg.query(`DELETE FROM content_revisions WHERE version = 1`)
      ).rejects.toThrow(/append-only/i);

      // Apply DOWN migration 0002 -> reversible rollback with data intact
      await pg.exec(sql2Down);

      const postDownSettings = await pg.query<{ min_bill_amount: string }>(
        `SELECT min_bill_amount::text FROM settings WHERE business_id = $1`,
        [bizId]
      );
      expect(Number(postDownSettings.rows[0]?.min_bill_amount)).toBe(150.5);

      const postDownEvent = await pg.query<{ bill_amount: string }>(
        `SELECT bill_amount::text FROM stamp_events WHERE idempotency_key = 'idem-base-1'`
      );
      expect(Number(postDownEvent.rows[0]?.bill_amount)).toBe(420.75);

      const postDownCust = await pg.query<{ c: string }>(`SELECT count(*)::text AS c FROM customers`);
      expect(postDownCust.rows[0]?.c).toBe("1");
    } finally {
      await pg.close();
    }
  });
});
