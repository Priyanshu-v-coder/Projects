# Operations, Backup & Handover Runbook

## 1. Deployment & Zero-Downtime Migrations
1. Run `npm run db:migrate` against production PostgreSQL (`DATABASE_MIGRATE_URL`) before shifting traffic (migrations are additive and wrapped in transactions).
2. Configure **Vercel Project Settings → General → Node.js Version: `24.x`** (matches `.nvmrc` and `package.json#engines`), then deploy Next.js app to Vercel (with `vercel.json` cron configured for `/api/cron/daily`).
3. Verify `GET /api/health` returns `{"status":"ok"}`.

### Post-Upgrade Minimum Bill Adjustment (`min_bill_amount_paise = 0` → `₹400`)
When upgrading from v2 baseline databases where `settings.min_bill_amount` was `0`, migration `0002_srs_v2_upgrade.sql` preserves the existing value as `min_bill_amount_paise = 0` (no silent behavior change for live stores). To enable the SRS default ₹400 minimum qualifying bill on an upgraded database, run:
```sql
UPDATE settings
SET min_bill_amount_paise = 40000,
    min_bill_amount = 400.00,
    updated_at = now()
WHERE min_bill_amount_paise = 0;
```
Or update it directly in **Owner Console → Loyalty Rules**. Fresh installs seeded by `npm run db:seed` start with `min_bill_amount_paise = 40000` (₹400) and `welcome_stamp_enabled = false`.

## 2. Database Backup & Restore
- **Managed PITR (Neon/Supabase):** Enable Point-in-Time Recovery (7–30 days) in provider settings.
- **Manual Backup:** `pg_dump "$DATABASE_URL" -Fc -f tealogy_$(date +%F).dump`
- **Tested Restore:** `pg_restore --clean --if-exists -d "$TARGET_DATABASE_URL" tealogy_YYYY-MM-DD.dump`

## 3. Secret Rotation & Incident Response
- **Rotate `SESSION_SECRET` / `CRON_SECRET`:** Update env var and redeploy (invalidates active sessions safely; run `DELETE FROM sessions;` if immediate global logout is needed).
- **Revoke Compromised Cashier:** Admin → **Staff & QRs** → toggle Cashier **Disabled** (all cashier sessions are revoked immediately).
- **Reset Admin 2FA:** If owner loses both authenticator & recovery codes, connect via authenticated DB console (`UPDATE users_admin SET totp_enabled = false, totp_secret_encrypted = NULL WHERE email = '...';`), log in, and re-enroll TOTP immediately.

## 4. Client Handover Checklist
- [ ] Transfer domain DNS & SSL ownership to client
- [ ] Transfer GitHub repository & Vercel project ownership
- [ ] Transfer managed PostgreSQL (Neon/Supabase) & PITR backups
- [ ] Transfer Cloudflare Turnstile & Sentry projects
- [ ] Deliver all production credentials (`DATABASE_URL`, `SESSION_SECRET`, `PASSWORD_PEPPER`, `TOTP_ENCRYPTION_KEY`, `CRON_SECRET`, initial Admin credentials) via encrypted password manager
- [ ] Deliver printable table QR PDF (`/api/admin/tables/pdf`)
- [ ] Confirm client ownership/license statement in project agreement
