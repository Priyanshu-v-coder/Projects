import { afterEach, describe, expect, it } from "vitest";
import { getEnv, resetEnvCacheForTest } from "@/server/config/env";

const ORIGINAL_ENV = { ...process.env };

function setValidProdEnv() {
  Object.assign(process.env, {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://user:pass@db.example.com:5432/loyalty",
    E2E_LOCAL_PGLITE: "",
    ENFORCE_ADMIN_2FA: "true",
    SESSION_SECRET: "x9K!mP2#qR7$vN4&wL8*zB5@cF3^jH6%",
    PASSWORD_PEPPER: "a2D$fG6^hJ9*kL3!mN7#pQ4&rS8@tV5%",
    TOTP_ENCRYPTION_KEY: "z8X#cV4$bN7@mK2!qW5&eR9*tY3^uI6%",
    CRON_SECRET: "cR7!nM4@kL9#pQ2$vW6&zX8*bN3^",
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAA_site_key_valid",
    TURNSTILE_SECRET_KEY: "0x4AAAAAAA_secret_key_valid",
    UPSTASH_REDIS_REST_URL: "",
    UPSTASH_REDIS_REST_TOKEN: "",
  });
  resetEnvCacheForTest();
}

describe("Verification Item 4: Production Boot Validation", () => {
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    resetEnvCacheForTest();
  });

  it("boots cleanly with strong secrets, Postgres URL, Turnstile, 2FA enforced & DB rate limiter", () => {
    setValidProdEnv();
    const env = getEnv();
    expect(env.isProduction).toBe(true);
    expect(env.enforceAdmin2fa).toBe(true);
  });

  it("boots cleanly when Upstash Redis is properly configured", () => {
    setValidProdEnv();
    process.env.UPSTASH_REDIS_REST_URL = "https://us1-merry.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "AX_valid_upstash_token_1234567890";
    resetEnvCacheForTest();
    expect(getEnv().upstashUrl).toBe("https://us1-merry.upstash.io");
  });

  it("fails boot if E2E_LOCAL_PGLITE is set in production", () => {
    setValidProdEnv();
    process.env.E2E_LOCAL_PGLITE = "1";
    resetEnvCacheForTest();
    expect(() => getEnv()).toThrow(/E2E_LOCAL_PGLITE/);
  });

  it("fails boot if ENFORCE_ADMIN_2FA is not true in production", () => {
    setValidProdEnv();
    process.env.ENFORCE_ADMIN_2FA = "false";
    resetEnvCacheForTest();
    expect(() => getEnv()).toThrow(/ENFORCE_ADMIN_2FA/);
  });

  it("fails boot if SESSION_SECRET, PASSWORD_PEPPER, or TOTP_ENCRYPTION_KEY are missing or weak", () => {
    for (const key of ["SESSION_SECRET", "PASSWORD_PEPPER", "TOTP_ENCRYPTION_KEY"] as const) {
      setValidProdEnv();
      process.env[key] = "";
      resetEnvCacheForTest();
      expect(() => getEnv()).toThrow(new RegExp(key));

      setValidProdEnv();
      process.env[key] = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
      resetEnvCacheForTest();
      expect(() => getEnv()).toThrow(new RegExp(key));

      setValidProdEnv();
      process.env[key] = "changeme-secret-0123456789abcdef";
      resetEnvCacheForTest();
      expect(() => getEnv()).toThrow(new RegExp(key));
    }
  });

  it("fails boot if DATABASE_URL is missing or invalid in production", () => {
    setValidProdEnv();
    process.env.DATABASE_URL = "";
    resetEnvCacheForTest();
    expect(() => getEnv()).toThrow(/DATABASE_URL/);
  });

  it("fails boot if Turnstile is missing or half-configured in production", () => {
    setValidProdEnv();
    process.env.TURNSTILE_SECRET_KEY = "";
    resetEnvCacheForTest();
    expect(() => getEnv()).toThrow(/TURNSTILE/i);
  });

  it("fails boot if Redis is misconfigured (missing token or non-https URL)", () => {
    setValidProdEnv();
    process.env.UPSTASH_REDIS_REST_URL = "https://us1-merry.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "";
    resetEnvCacheForTest();
    expect(() => getEnv()).toThrow(/Upstash Redis/);

    setValidProdEnv();
    process.env.UPSTASH_REDIS_REST_URL = "http://insecure-redis.local";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token123";
    resetEnvCacheForTest();
    expect(() => getEnv()).toThrow(/https:\/\//);
  });

  it("fails boot if S3 storage is partially configured or uses non-https endpoint in production", () => {
    setValidProdEnv();
    process.env.S3_ENDPOINT = "https://r2.example.com";
    process.env.S3_BUCKET = "my-bucket";
    process.env.S3_ACCESS_KEY_ID = "";
    process.env.S3_SECRET_ACCESS_KEY = "";
    resetEnvCacheForTest();
    expect(() => getEnv()).toThrow(/S3 storage/i);

    setValidProdEnv();
    process.env.S3_ENDPOINT = "http://insecure-s3.local";
    process.env.S3_BUCKET = "my-bucket";
    process.env.S3_ACCESS_KEY_ID = "accesskey";
    process.env.S3_SECRET_ACCESS_KEY = "secretkey";
    resetEnvCacheForTest();
    expect(() => getEnv()).toThrow(/S3_ENDPOINT must use https:\/\//i);

    setValidProdEnv();
    process.env.S3_ENDPOINT = "https://r2.example.com";
    process.env.S3_BUCKET = "my-bucket";
    process.env.S3_ACCESS_KEY_ID = "accesskey";
    process.env.S3_SECRET_ACCESS_KEY = "secretkey";
    resetEnvCacheForTest();
    expect(getEnv().s3Bucket).toBe("my-bucket");
  });
});
