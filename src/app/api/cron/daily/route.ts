import crypto from "crypto";
import { NextResponse } from "next/server";
import { and, isNull, lt, sql } from "drizzle-orm";
import { logError, logInfo } from "@/lib/logger";
import { getEnv } from "@/server/config/env";
import { ensureDbReady } from "@/server/db";
import { business, customers, rateLimits, sessions } from "@/server/db/schema";
import { runDailyExpiryAndReconcile } from "@/server/services/loyalty-engine";

function verifyBearerSecret(req: Request, expected: string): boolean {
  const auth = req.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!auth.startsWith(prefix)) return false;
  const candidate = auth.slice(prefix.length).trim();
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(expected));
}

export async function POST(req: Request) {
  return handleCron(req);
}

export async function GET(req: Request) {
  return handleCron(req);
}

async function handleCron(req: Request) {
  const env = getEnv();
  if (!verifyBearerSecret(req, env.cronSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = await ensureDbReady();
    const now = new Date();

    // 1. Expire stale 2-month cycles / 30-day claim windows + reconcile ledgers
    const { expiredCount, mismatches } = await runDailyExpiryAndReconcile(now, db);
    if (mismatches > 0) {
      logError("cron.reconciliation_mismatch", new Error("Cycle ledger mismatch"), {
        mismatches,
      });
    }

    // 2. Purge expired sessions and rate limit rows
    await db.delete(sessions).where(lt(sessions.expiresAt, now));
    await db.delete(rateLimits).where(lt(rateLimits.resetAt, now));

    // 3. Enforce 24-month inactivity retention anonymization
    const businesses = await db.select().from(business);
    let anonymizedCount = 0;
    for (const biz of businesses) {
      const cutoff = new Date(now);
      cutoff.setUTCMonth(cutoff.getUTCMonth() - biz.dataRetentionMonths);
      const stale = await db
        .update(customers)
        .set({
          name: "Expired Retention Member",
          phoneE164: sql`'retained-' || ${customers.id}`,
          pinHash: "DELETED",
          status: "deleted",
          deletedAt: now,
        })
        .where(
          and(
            isNull(customers.deletedAt),
            lt(customers.updatedAt, cutoff)
          )
        )
        .returning({ id: customers.id });
      anonymizedCount += stale.length;
    }

    logInfo("cron.daily_complete", { expiredCount, mismatches, anonymizedCount });
    return NextResponse.json({
      ok: true,
      expiredCount,
      mismatches,
      anonymizedCount,
    });
  } catch (err) {
    logError("cron.daily_failed", err);
    return NextResponse.json({ error: "Cron maintenance failed" }, { status: 500 });
  }
}
