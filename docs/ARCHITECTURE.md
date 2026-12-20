# System Architecture

## Overview
- **Client Layer:** Mobile-first Next.js App Router React UIs (Customer `100dvh` PWA, Cashier Scanner PWA, Admin Console) communicating exclusively via same-origin Route Handlers.
- **Security & Middleware Layer:** Per-request CSP nonce generation, role-scoped `Permissions-Policy`, Origin + double-submit CSRF checks, Postgres/Upstash rate limiting, and Cloudflare Turnstile.
- **Domain Service Layer (`src/server/services/loyalty-engine.ts`):** Pure ACID transaction functions using `SELECT ... FOR UPDATE` on `card_cycles` and `customers`.
- **Database Layer:** PostgreSQL 16 with RLS enabled, append-only triggers on `audit_log` & `stamp_events`, and partial unique indexes.

## Entity-Relationship Diagram

```mermaid
erDiagram
  business ||--|| settings : configures
  business ||--o{ users_admin : has
  business ||--o{ users_cashier : has
  business ||--o{ customers : owns
  business ||--o{ tables : has
  business ||--o{ reward_items : offers
  business ||--o{ terms_versions : publishes
  customers ||--o{ card_cycles : holds
  card_cycles ||--o{ stamp_events : records
  card_cycles ||--o| redemptions : unlocks
  redemptions ||--|{ redemption_items : snapshots
  reward_items ||--o{ redemption_items : referenced_by
```
