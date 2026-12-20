# Changelog

## v2.0.0 — Client Handover Release
- Complete rewrite on Next.js 15 App Router, TypeScript strict, Drizzle ORM + PostgreSQL.
- Implemented 12-stamp cycle engine with 2-month expiry, 30-day claim window, 1/day + 60-min cooldown, idempotency, 10-min cashier void, and 3-of-10 catalog redemption.
- Implemented Code 128 (`jsbarcode`) single-screen `100dvh` customer PWA with bottom sheets, wake-lock zoom, T&C versioning, and self-service data export/deletion.
- Implemented Cashier PWA with `BarcodeDetector` + `@zxing/browser` scanner and USB scanner support.
- Implemented 6-section Admin Panel with TOTP 2FA, printable A5 table QR PDF generator, CSV import/export, customer merge, and immutable audit log.
