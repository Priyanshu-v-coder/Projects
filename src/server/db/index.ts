import fs from "fs";
import path from "path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "@/server/config/env";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema>;

type DbState = {
  pool: Pool | null;
  dbInstance: AppDatabase | null;
  testDbOverride: AppDatabase | null;
  localE2eBootPromise: Promise<AppDatabase> | null;
};

const globalForDb = globalThis as unknown as { __loyaltyDbState?: DbState };
const state: DbState =
  globalForDb.__loyaltyDbState ??
  (globalForDb.__loyaltyDbState = {
    pool: null,
    dbInstance: null,
    testDbOverride: null,
    localE2eBootPromise: null,
  });

export function setTestDbOverride(db: AppDatabase | null) {
  state.testDbOverride = db;
}

function safeDbErrorMessage(err: unknown): { code?: string; message: string } {
  if (!err || typeof err !== "object") return { message: String(err) };
  const e = err as { code?: unknown; message?: unknown };
  return {
    code: typeof e.code === "string" ? e.code : undefined,
    message: typeof e.message === "string" ? e.message : "Database pool error",
  };
}

export function getPool(): Pool {
  if (state.pool) return state.pool;
  const env = getEnv();
  if (!env.databaseUrl) {
    throw new Error("DATABASE_URL is not configured.");
  }
  const isLocal =
    env.databaseUrl.includes("localhost") || env.databaseUrl.includes("127.0.0.1");

  const pool = new Pool({
    connectionString: env.databaseUrl,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: isLocal ? undefined : { rejectUnauthorized: true },
  });

  // Never crash the process on idle client errors; never log connection parameters or secrets.
  pool.on("error", (err) => {
    const safe = safeDbErrorMessage(err);
    if (process.env.LOG_LEVEL === "debug") {
      console.debug("[db.pool.idle_error]", safe);
    }
  });

  state.pool = pool;
  return state.pool;
}

/**
 * Local-only embedded PostgreSQL bootstrapper for Playwright/Lighthouse verification
 * when `E2E_LOCAL_PGLITE=1` is explicitly set and no external PostgreSQL server is running.
 * NEVER seeds or creates an owner in production.
 */
export async function ensureDbReady(): Promise<AppDatabase> {
  if (state.testDbOverride) return state.testDbOverride;
  if (state.dbInstance) return state.dbInstance;
  const env = getEnv();
  if (env.databaseUrl || env.isProduction) {
    return getDb();
  }
  if (process.env.E2E_LOCAL_PGLITE === "1") {
    if (!state.localE2eBootPromise) {
      state.localE2eBootPromise = (async () => {
        const { PGlite } = await import("@electric-sql/pglite");
        const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
        const pgliteDir = path.join(process.cwd(), ".pglite-e2e");
        const pglite = new PGlite(pgliteDir);
        const drizzleDir = path.join(process.cwd(), "drizzle");
        const files = fs
          .readdirSync(drizzleDir)
          .filter((f) => f.endsWith(".sql") && !f.endsWith(".down.sql"))
          .sort();
        for (const f of files) {
          let sqlText = fs.readFileSync(path.join(drizzleDir, f), "utf8");
          sqlText = sqlText.replace(/CREATE EXTENSION IF NOT EXISTS pgcrypto;/gi, "");
          await pglite.exec(sqlText);
        }
        const db = drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
        const { seedDatabase } = await import("./seed");
        await seedDatabase(db, {
          includeDemo: true,
          adminPassword: process.env.SEED_ADMIN_PASSWORD || undefined,
        });
        state.dbInstance = db;
        return db;
      })();
    }
    return state.localE2eBootPromise;
  }
  return getDb();
}

export function getDb(): AppDatabase {
  if (state.testDbOverride) return state.testDbOverride;
  if (!state.dbInstance) {
    state.dbInstance = drizzle(getPool(), { schema });
  }
  return state.dbInstance;
}

export async function closeDb() {
  if (state.pool) {
    const p = state.pool;
    state.pool = null;
    state.dbInstance = null;
    await p.end();
  }
}

export async function resetDbForTests() {
  state.testDbOverride = null;
  state.localE2eBootPromise = null;
  await closeDb();
  state.dbInstance = null;
}

export function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; cause?: { code?: string }; message?: string };
  const code = e.code ?? e.cause?.code;
  if (code === "23505") return true;
  const msg = e.message ?? "";
  return msg.includes("duplicate key value violates unique constraint");
}
