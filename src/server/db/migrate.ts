import fs from "fs";
import path from "path";
import { Pool } from "pg";
import { getEnv } from "../config/env";

export async function runSqlMigrations(executor: {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
}) {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS _schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const drizzleDir = path.join(process.cwd(), "drizzle");
  const files = fs
    .readdirSync(drizzleDir)
    .filter((f) => f.endsWith(".sql") && !f.endsWith(".down.sql"))
    .sort();

  const appliedRes = await executor.query("SELECT filename FROM _schema_migrations");
  const applied = new Set(appliedRes.rows.map((r) => String(r.filename)));

  for (const file of files) {
    if (applied.has(file)) continue;
    const sqlText = fs.readFileSync(path.join(drizzleDir, file), "utf8");
    await executor.query("BEGIN");
    try {
      await executor.query(sqlText);
      await executor.query("INSERT INTO _schema_migrations (filename) VALUES ($1)", [file]);
      await executor.query("COMMIT");
    } catch (err) {
      await executor.query("ROLLBACK").catch(() => {});
      throw new Error(`Migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

async function main() {
  const env = getEnv();
  const conn = env.databaseMigrateUrl || env.databaseUrl;
  if (!conn) {
    throw new Error("DATABASE_URL or DATABASE_MIGRATE_URL must be set to run migrations.");
  }
  const isLocal = conn.includes("localhost") || conn.includes("127.0.0.1");
  const pool = new Pool({
    connectionString: conn,
    ssl: isLocal ? undefined : { rejectUnauthorized: true },
  });
  try {
    await runSqlMigrations(pool);
    console.log("All PostgreSQL migrations applied successfully.");
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
