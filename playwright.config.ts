import crypto from "crypto";
import { defineConfig } from "@playwright/test";

const ephemeralHex = () => crypto.randomBytes(32).toString("hex");
const hasRealDb = Boolean(process.env.DATABASE_URL?.trim());

// Official Cloudflare always-pass Turnstile TEST keys (public, non-secret)
const TEST_TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
const TEST_TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";

export default defineConfig({
  testDir: "./tests/e2e",
  reporter: [["list"]],
  timeout: 180_000,
  expect: {
    timeout: 20_000,
  },
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://127.0.0.1:3025",
    headless: true,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: hasRealDb
          ? "npm run start -- -p 3025"
          : "npm run dev -- -p 3025",
        url: "http://127.0.0.1:3025/api/health",
        reuseExistingServer: false,
        timeout: 90_000,
        stdout: "pipe",
        stderr: "pipe",
        env: hasRealDb
          ? {
              ...process.env,
              // Never set E2E_LOCAL_PGLITE against a production server
              E2E_LOCAL_PGLITE: "",
              ENFORCE_ADMIN_2FA: process.env.ENFORCE_ADMIN_2FA || "true",
              SESSION_SECRET: process.env.SESSION_SECRET || ephemeralHex(),
              PASSWORD_PEPPER: process.env.PASSWORD_PEPPER || ephemeralHex(),
              TOTP_ENCRYPTION_KEY: process.env.TOTP_ENCRYPTION_KEY || ephemeralHex(),
              CRON_SECRET: process.env.CRON_SECRET || ephemeralHex(),
              NEXT_PUBLIC_TURNSTILE_SITE_KEY:
                process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || TEST_TURNSTILE_SITE_KEY,
              TURNSTILE_SECRET_KEY:
                process.env.TURNSTILE_SECRET_KEY || TEST_TURNSTILE_SECRET_KEY,
              HTTP_PROXY: "",
              HTTPS_PROXY: "",
              http_proxy: "",
              https_proxy: "",
            }
          : {
              ...process.env,
              E2E_LOCAL_PGLITE: "1",
              SEED_DEMO_DATA: "true",
              ENFORCE_ADMIN_2FA: "false",
              SESSION_SECRET: process.env.SESSION_SECRET || ephemeralHex(),
              PASSWORD_PEPPER: process.env.PASSWORD_PEPPER || ephemeralHex(),
              TOTP_ENCRYPTION_KEY: process.env.TOTP_ENCRYPTION_KEY || ephemeralHex(),
              CRON_SECRET: process.env.CRON_SECRET || ephemeralHex(),
              HTTP_PROXY: "",
              HTTPS_PROXY: "",
              http_proxy: "",
              https_proxy: "",
            },
      },
});
