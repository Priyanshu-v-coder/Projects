# Tealogy Loyalty v2 — Production Client-Handover System

A production-ready, security-hardened digital 12-stamp card loyalty platform built with **Next.js 15 (App Router, TypeScript)**, **PostgreSQL + Drizzle ORM**, **Code 128 barcodes**, and **3 isolated role portals** (Customer, Cashier, Admin).

## Setup in Under 10 Minutes

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start local PostgreSQL** (via Docker or a hosted Neon/Supabase URL):
   ```bash
   docker compose up -d
   ```

3. **Configure `.env`:**
   ```bash
   cp .env.example .env
   ```
   Generate secrets (`SESSION_SECRET`, `PASSWORD_PEPPER`, `TOTP_ENCRYPTION_KEY`, `CRON_SECRET`):
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   Set `DATABASE_URL` and `SEED_ADMIN_PASSWORD` (min 12 chars).

4. **Run SQL migrations & seed:**
   ```bash
   npm run db:migrate
   npm run db:seed
   ```

5. **Run verification & start app:**
   ```bash
   npm run lint
   npm run typecheck
   npm test
   npm run build
   npm run dev
   ```

## Portals
- **Customer:** `http://localhost:3000/` or `/t/<tableToken>`
- **Cashier POS:** `http://localhost:3000/cashier/login`
- **Owner Admin:** `http://localhost:3000/admin/login` (enable mandatory TOTP 2FA on first login in **Settings**)

## Documentation
- [Architecture & ER Diagram](docs/ARCHITECTURE.md)
- [Security & OWASP ASVS Level 2](SECURITY.md)
- [Admin Guide](docs/ADMIN_GUIDE.md)
- [Cashier Quick Start](docs/CASHIER_GUIDE.md)
- [Customer FAQ](docs/CUSTOMER_FAQ.md)
- [Operations & Handover Runbook](docs/RUNBOOK.md)
