import crypto from "crypto";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().optional(),
  DATABASE_MIGRATE_URL: z.string().optional(),
  TEST_DATABASE_URL: z.string().optional(),
  E2E_LOCAL_PGLITE: z.string().optional(),
  SESSION_SECRET: z.string().optional(),
  PASSWORD_PEPPER: z.string().optional(),
  TOTP_ENCRYPTION_KEY: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  SEED_BUSINESS_NAME: z.string().optional(),
  SEED_BUSINESS_SLUG: z.string().optional(),
  SEED_ADMIN_EMAIL: z.string().email().optional(),
  SEED_ADMIN_PASSWORD: z.string().optional(),
  SEED_DEMO_DATA: z.enum(["true", "false"]).optional(),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional(),
  TURNSTILE_SECRET_KEY: z.string().optional(),
  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_PUBLIC_BASE_URL: z.string().optional(),
  ENFORCE_ADMIN_2FA: z.enum(["true", "false"]).optional(),
  SENTRY_DSN: z.string().optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().optional(),
});

const WEAK_PATTERNS = ["changeme", "default", "example", "e2e-", "password", "12345678"];

function assertStrongSecret(name: string, value: string | undefined, minLen = 32): string {
  const v = value?.trim() || "";
  if (v.length < minLen) {
    throw new Error(`Missing or short production secret ${name} (min ${minLen} chars)`);
  }
  const uniqueChars = new Set(v).size;
  if (uniqueChars < 10) {
    throw new Error(`Weak low-entropy production secret: ${name}`);
  }
  const lower = v.toLowerCase();
  if (WEAK_PATTERNS.some((p) => lower.includes(p))) {
    throw new Error(`Weak placeholder pattern detected in production secret: ${name}`);
  }
  return v;
}

function parseEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid environment variables: ${parsed.error.message}`);
  }
  const e = parsed.data;
  const isProd = e.NODE_ENV === "production";

  if (isProd) {
    // 1. Disallow E2E_LOCAL_PGLITE in production
    const pgliteFlag = e.E2E_LOCAL_PGLITE?.trim().toLowerCase();
    if (pgliteFlag && pgliteFlag !== "0" && pgliteFlag !== "false") {
      throw new Error("E2E_LOCAL_PGLITE must never be enabled in production");
    }

    // 2. Require ENFORCE_ADMIN_2FA === "true"
    if (e.ENFORCE_ADMIN_2FA !== "true") {
      throw new Error("ENFORCE_ADMIN_2FA must be set to 'true' in production");
    }

    // 3. Require valid PostgreSQL DATABASE_URL
    const dbUrl = e.DATABASE_URL?.trim() || "";
    if (!dbUrl.startsWith("postgres://") && !dbUrl.startsWith("postgresql://")) {
      throw new Error("DATABASE_URL must be a valid PostgreSQL URL in production");
    }

    // 4. Require strong cryptographic secrets
    assertStrongSecret("SESSION_SECRET", e.SESSION_SECRET, 32);
    assertStrongSecret("PASSWORD_PEPPER", e.PASSWORD_PEPPER, 32);
    assertStrongSecret("TOTP_ENCRYPTION_KEY", e.TOTP_ENCRYPTION_KEY, 32);
    assertStrongSecret("CRON_SECRET", e.CRON_SECRET, 24);

    // 5. Require Turnstile keys (both site key and secret key)
    const tsSite = e.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";
    const tsSecret = e.TURNSTILE_SECRET_KEY?.trim() || "";
    if (!tsSite || !tsSecret) {
      throw new Error(
        "Both NEXT_PUBLIC_TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are required in production"
      );
    }

    // 6. Validate Redis rate limiter if partially configured (otherwise DB rate_limits is used)
    const upUrl = e.UPSTASH_REDIS_REST_URL?.trim() || "";
    const upTok = e.UPSTASH_REDIS_REST_TOKEN?.trim() || "";
    if ((upUrl && !upTok) || (!upUrl && upTok)) {
      throw new Error(
        "Misconfigured Upstash Redis: both UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set together"
      );
    }
    if (upUrl && !upUrl.startsWith("https://")) {
      throw new Error("UPSTASH_REDIS_REST_URL must use https:// in production");
    }

    // 7. Validate object storage config if any S3 variable is set (no silent half-config in prod)
    const s3Endpoint = e.S3_ENDPOINT?.trim() || "";
    const s3Bucket = e.S3_BUCKET?.trim() || "";
    const s3Access = e.S3_ACCESS_KEY_ID?.trim() || "";
    const s3Secret = e.S3_SECRET_ACCESS_KEY?.trim() || "";
    const anyS3 = Boolean(s3Endpoint || s3Bucket || s3Access || s3Secret);
    const allS3 = Boolean(s3Endpoint && s3Bucket && s3Access && s3Secret);
    if (anyS3 && !allS3) {
      throw new Error(
        "Misconfigured S3 storage: S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY must all be set together"
      );
    }
    if (s3Endpoint && !s3Endpoint.startsWith("https://")) {
      throw new Error("S3_ENDPOINT must use https:// in production");
    }
  }

  // Deterministic ephemeral dev/test keys only outside production
  const devSeed = `${process.cwd()}:loyalty-dev-ephemeral`;
  const devHash = (label: string) =>
    crypto.createHash("sha256").update(`${devSeed}:${label}`).digest("hex");

  return {
    nodeEnv: e.NODE_ENV,
    isProduction: isProd,
    databaseUrl: e.DATABASE_URL?.trim() || "",
    databaseMigrateUrl: e.DATABASE_MIGRATE_URL?.trim() || e.DATABASE_URL?.trim() || "",
    testDatabaseUrl: e.TEST_DATABASE_URL?.trim() || "",
    sessionSecret: e.SESSION_SECRET?.trim() || devHash("session"),
    passwordPepper: e.PASSWORD_PEPPER?.trim() || devHash("pepper"),
    totpEncryptionKeyHex: (e.TOTP_ENCRYPTION_KEY?.trim() || devHash("totp")).slice(0, 64),
    cronSecret: e.CRON_SECRET?.trim() || devHash("cron"),
    seedBusinessName: e.SEED_BUSINESS_NAME?.trim() || "Digital Loyalty Cafe",
    seedBusinessSlug: e.SEED_BUSINESS_SLUG?.trim() || "loyalty-cafe",
    seedAdminEmail: e.SEED_ADMIN_EMAIL?.trim() || "owner@example.com",
    seedAdminPassword: e.SEED_ADMIN_PASSWORD?.trim() || "",
    seedDemoData: e.SEED_DEMO_DATA === "true" || !isProd,
    turnstileSiteKey: e.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "",
    turnstileSecretKey: e.TURNSTILE_SECRET_KEY?.trim() || "",
    upstashUrl: e.UPSTASH_REDIS_REST_URL?.trim() || "",
    upstashToken: e.UPSTASH_REDIS_REST_TOKEN?.trim() || "",
    s3Endpoint: e.S3_ENDPOINT?.trim() || "",
    s3Region: e.S3_REGION?.trim() || "auto",
    s3Bucket: e.S3_BUCKET?.trim() || "",
    s3AccessKeyId: e.S3_ACCESS_KEY_ID?.trim() || "",
    s3SecretAccessKey: e.S3_SECRET_ACCESS_KEY?.trim() || "",
    s3PublicBaseUrl: e.S3_PUBLIC_BASE_URL?.trim() || "",
    enforceAdmin2fa: e.ENFORCE_ADMIN_2FA === "true" || isProd,
    sentryDsn: e.SENTRY_DSN?.trim() || "",
    appUrl: e.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000",
  };
}

let cachedEnv: ReturnType<typeof parseEnv> | null = null;

export function getEnv() {
  if (!cachedEnv) {
    cachedEnv = parseEnv();
  }
  return cachedEnv;
}

export function resetEnvCacheForTest() {
  cachedEnv = null;
}
