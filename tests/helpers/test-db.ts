import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/server/db/schema";
import { setTestDbOverride, type AppDatabase } from "@/server/db";
import { seedDatabase } from "@/server/db/seed";

export interface TestDbContext {
  db: AppDatabase;
  businessId: string;
  isRealPg: boolean;
  cleanup: () => Promise<void>;
}

export async function createTestDb(options?: { includeDemo?: boolean }): Promise<TestDbContext> {
  const testPgUrl = process.env.TEST_DATABASE_URL?.trim();
  const drizzleDir = path.join(process.cwd(), "drizzle");
  const migrationFiles = fs
    .readdirSync(drizzleDir)
    .filter((f) => f.endsWith(".sql") && !f.endsWith(".down.sql"))
    .sort();

  if (testPgUrl) {
    const pool = new Pool({ connectionString: testPgUrl, max: 60 });
    await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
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
      cleanup: async () => {
        setTestDbOverride(null);
        await pool.end();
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
      setTestDbOverride(null);
      await pglite.close();
    },
  };
}
