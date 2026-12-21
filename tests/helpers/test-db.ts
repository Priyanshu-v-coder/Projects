import crypto from "crypto";
import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";
import * as schema from "@/server/db/schema";
import { resetDbForTests, setTestDbOverride, type AppDatabase } from "@/server/db";
import { seedDatabase } from "@/server/db/seed";

export interface TestDbContext {
  db: AppDatabase;
  businessId: string;
  isRealPg: boolean;
  pool?: Pool;
  databaseName?: string;
  cleanup: () => Promise<void>;
}

function buildDbUrlWithName(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function formatSafePgError(err: unknown): string {
  if (!err || typeof err !== "object") return String(err);
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === "string" ? ` (${e.code})` : "";
  const msg = typeof e.message === "string" ? e.message : "Database error";
  return `${msg}${code}`;
}

export async function createTestDb(options?: { includeDemo?: boolean }): Promise<TestDbContext> {
  const testPgUrl = process.env.TEST_DATABASE_URL?.trim();
  const drizzleDir = path.join(process.cwd(), "drizzle");
  const migrationFiles = fs
    .readdirSync(drizzleDir)
    .filter((f) => f.endsWith(".sql") && !f.endsWith(".down.sql"))
    .sort();

  if (testPgUrl) {
    // Create a fresh isolated database per test file so parallel Vitest files
    // never collide on pg_extension_name_index, DROP SCHEMA, or connection search_path.
    const dbName = `test_${crypto.randomBytes(6).toString("hex")}`;
    const adminUrl = buildDbUrlWithName(testPgUrl, "postgres");
    const isolatedUrl = buildDbUrlWithName(testPgUrl, dbName);

    const adminClient = new Client({ connectionString: adminUrl });
    adminClient.on("error", (err) => {
      if (process.env.LOG_LEVEL === "debug") {
        console.debug("[test-db.admin_client.error]", formatSafePgError(err));
      }
    });
    await adminClient.connect();
    try {
      await adminClient.query(`CREATE DATABASE "${dbName}"`);
    } catch (err) {
      throw new Error(`Failed to create test DB ${dbName}: ${formatSafePgError(err)}`);
    } finally {
      await adminClient.end();
    }

    const pool = new Pool({ connectionString: isolatedUrl, max: 60 });
    pool.on("error", (err) => {
      if (process.env.LOG_LEVEL === "debug") {
        console.debug("[test-db.pool.error]", formatSafePgError(err));
      }
    });

    for (const file of migrationFiles) {
      const sqlText = fs.readFileSync(path.join(drizzleDir, file), "utf8");
      await pool.query(sqlText);
    }
    const db = drizzlePg(pool, { schema });
    setTestDbOverride(db);
    const { businessId } = await seedDatabase(db, {
      includeDemo: options?.includeDemo ?? true,
      adminPassword: "TestAdmin!Pass123",
    });
    return {
      db,
      businessId,
      isRealPg: true,
      pool,
      databaseName: dbName,
      cleanup: async () => {
        // End BOTH the shared app pool and the isolated test pool BEFORE DROP DATABASE.
        await resetDbForTests();
        await pool.end().catch(() => {});

        const dropClient = new Client({ connectionString: adminUrl });
        dropClient.on("error", (err) => {
          if (process.env.LOG_LEVEL === "debug") {
            console.debug("[test-db.drop_client.error]", formatSafePgError(err));
          }
        });
        await dropClient.connect();
        try {
          await dropClient.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
        } catch (err) {
          throw new Error(`Failed to drop test DB ${dbName}: ${formatSafePgError(err)}`);
        } finally {
          await dropClient.end();
        }
      },
    };
  }

  // Embedded PostgreSQL (PGlite WASM) fallback when no external Postgres server is running
  const pglite = new PGlite();
  for (const file of migrationFiles) {
    let sqlText = fs.readFileSync(path.join(drizzleDir, file), "utf8");
    // PGlite ships pgcrypto built-in or ignores CREATE EXTENSION pgcrypto if unsupported
    sqlText = sqlText.replace(/CREATE EXTENSION IF NOT EXISTS pgcrypto;/gi, "");
    await pglite.exec(sqlText);
  }
  const db = drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
  setTestDbOverride(db);
  const { businessId } = await seedDatabase(db, {
    includeDemo: options?.includeDemo ?? true,
    adminPassword: "TestAdmin!Pass123",
  });

  return {
    db,
    businessId,
    isRealPg: false,
    cleanup: async () => {
      await resetDbForTests();
      await pglite.close();
    },
  };
}
