# Operations, Backup & Handover Runbook

## 1. Deployment & Zero-Downtime Migrations
1. Run `npm run db:migrate` against production PostgreSQL (`DATABASE_MIGRATE_URL`) before shifting traffic (migrations are additive and wrapped in transactions).
2. Deploy Next.js app to Vercel (with `vercel.json` cron configured for `/api/cron/daily`).
3. Verify `GET /api/health` returns `{"status":"ok"}`.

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
