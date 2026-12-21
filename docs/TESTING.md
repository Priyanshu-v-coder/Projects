# Testing & CI Parity

## Test Suites

- **Unit & Integration (Vitest):** `npm test` — runs all 14 files (`66` tests), including concurrency tests (50 parallel stamps from 5 cashiers, 20 parallel redemptions, 20 parallel owner adjustments, concurrent content publishes).
- **Playwright E2E:** `npm run test:e2e` — customer state matrix (54 combos across `360x640`, `375x667`, `390x844`), customer registration, cashier POS flow, and owner console + real 2FA onboarding.

## Local vs CI Differences

| Area | Local (Windows dev without Docker) | GitHub Actions CI |
|---|---|---|
| Database | Embedded `@electric-sql/pglite` (`E2E_LOCAL_PGLITE=1`) | Real `postgres:16-alpine` service over TCP |
| Next.js Server | `next dev` (production boot guard refuses `E2E_LOCAL_PGLITE`) | `next build && next start` (production mode) |
| Owner 2FA | `ENFORCE_ADMIN_2FA=false` locally (onboarding still exercised when `mustChangePassword` / `!totpEnabled`) | `ENFORCE_ADMIN_2FA=true` (full forced password change + TOTP enrolment using `generateTotpCode`) |
| Turnstile | Optional locally | Official Cloudflare always-pass TEST keys |
| Secrets & Owner Password | Generated per run via env vars (never hardcoded) | Generated at runtime via `openssl rand` into `$GITHUB_ENV` |

## Artifacts

CI uploads `test-results/` on every run (`if: always()`) as **`e2e-test-results`**, plus screenshots in **`phase4-customer-card-screens`**.
