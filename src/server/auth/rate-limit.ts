import { and, eq, sql } from "drizzle-orm";
import { getEnv } from "@/server/config/env";
import { ensureDbReady, type AppDatabase } from "@/server/db";
import { loginAttempts, rateLimits } from "@/server/db/schema";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Sliding/fixed window rate limiter: uses Upstash Redis if configured,
 * otherwise uses PostgreSQL atomic upsert on `rate_limits`.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  dbOverride?: AppDatabase
): Promise<RateLimitResult> {
  const env = getEnv();

  if (env.upstashUrl && env.upstashToken) {
    try {
      const res = await fetch(`${env.upstashUrl}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.upstashToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", key],
          ["EXPIRE", key, windowSeconds, "NX"],
          ["TTL", key],
        ]),
      });
      if (res.ok) {
        const data = (await res.json()) as Array<{ result?: number }>;
        const count = Number(data[0]?.result ?? 1);
        const ttl = Math.max(1, Number(data[2]?.result ?? windowSeconds));
        return {
          allowed: count <= limit,
          remaining: Math.max(0, limit - count),
          retryAfterSeconds: count <= limit ? 0 : ttl,
        };
      }
    } catch {
      // Fall through to Postgres limiter on transient Redis failure
    }
  }

  const db = dbOverride ?? (await ensureDbReady());
  const now = new Date();
  const nextReset = new Date(now.getTime() + windowSeconds * 1000);

  const [row] = await db
    .insert(rateLimits)
    .values({
      key,
      count: 1,
      resetAt: nextReset,
    })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.resetAt} <= now() THEN 1 ELSE ${rateLimits.count} + 1 END`,
        resetAt: sql`CASE WHEN ${rateLimits.resetAt} <= now() THEN ${nextReset.toISOString()}::timestamptz ELSE ${rateLimits.resetAt} END`,
      },
    })
    .returning();

  const count = Number(row?.count ?? 1);
  const resetAt = row?.resetAt ?? nextReset;
  const retryAfterSeconds = Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000));

  return {
    allowed: count <= limit,
    remaining: Math.max(0, limit - count),
    retryAfterSeconds: count <= limit ? 0 : retryAfterSeconds,
  };
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export async function assertNotLockedOut(
  role: string,
  identifierHash: string,
  ipHash: string,
  dbOverride?: AppDatabase
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  const db = dbOverride ?? (await ensureDbReady());
  const [attempt] = await db
    .select()
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.role, role),
        eq(loginAttempts.identifierHash, identifierHash),
        eq(loginAttempts.ipHash, ipHash)
      )
    )
    .limit(1);

  if (attempt?.lockedUntil && attempt.lockedUntil.getTime() > Date.now()) {
    return {
      locked: true,
      retryAfterSeconds: Math.ceil((attempt.lockedUntil.getTime() - Date.now()) / 1000),
    };
  }
  return { locked: false, retryAfterSeconds: 0 };
}

export async function recordFailedLogin(
  role: string,
  identifierHash: string,
  ipHash: string,
  dbOverride?: AppDatabase
): Promise<{ failedCount: number; lockedUntil: Date | null }> {
  const db = dbOverride ?? (await ensureDbReady());
  const now = new Date();
  const [existing] = await db
    .select()
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.role, role),
        eq(loginAttempts.identifierHash, identifierHash),
        eq(loginAttempts.ipHash, ipHash)
      )
    )
    .limit(1);

  const prevCount =
    existing && (!existing.lockedUntil || existing.lockedUntil.getTime() > now.getTime() - 3600_000)
      ? existing.failedCount
      : 0;
  const nextCount = prevCount + 1;
  const lockedUntil =
    nextCount >= MAX_FAILED_ATTEMPTS
      ? new Date(now.getTime() + LOCKOUT_MINUTES * 60_000)
      : null;

  await db
    .insert(loginAttempts)
    .values({
      role,
      identifierHash,
      ipHash,
      failedCount: nextCount,
      lockedUntil,
      lastAttemptAt: now,
    })
    .onConflictDoUpdate({
      target: [loginAttempts.role, loginAttempts.identifierHash, loginAttempts.ipHash],
      set: {
        failedCount: nextCount,
        lockedUntil,
        lastAttemptAt: now,
      },
    });

  return { failedCount: nextCount, lockedUntil };
}

export async function clearLoginAttempts(
  role: string,
  identifierHash: string,
  ipHash: string,
  dbOverride?: AppDatabase
): Promise<void> {
  const db = dbOverride ?? (await ensureDbReady());
  await db
    .delete(loginAttempts)
    .where(
      and(
        eq(loginAttempts.role, role),
        eq(loginAttempts.identifierHash, identifierHash),
        eq(loginAttempts.ipHash, ipHash)
      )
    );
}
