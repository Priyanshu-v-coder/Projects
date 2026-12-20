import crypto from "crypto";
import { defineConfig } from "@playwright/test";

const ephemeralHex = () => crypto.randomBytes(32).toString("hex");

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
        command: process.env.DATABASE_URL
          ? "npm run start -- -p 3025"
          : "npm run dev -- -p 3025",
        port: 3025,
        reuseExistingServer: false,
        timeout: 90_000,
        env: {
          ...process.env,
          E2E_LOCAL_PGLITE: process.env.DATABASE_URL ? "0" : "1",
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
