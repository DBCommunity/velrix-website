/**
 * Draait alle SQL-bestanden in database/migrations/ op volgorde, precies één
 * keer per database (bijgehouden in schema_migrations).
 *
 *   npm run db:migrate
 */
import "dotenv/config";
import { config } from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";

config({ path: ".env.local", override: false });

export async function migrate(connectionString: string, log = console.log): Promise<string[]> {
  const client = new Client({
    connectionString,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  });
  await client.connect();
  const applied: string[] = [];
  try {
    await client.query(`create table if not exists schema_migrations (
      name text primary key, applied_at timestamptz not null default now())`);
    await client.query(`alter table schema_migrations enable row level security`);
    const done = new Set(
      (await client.query<{ name: string }>(`select name from schema_migrations`)).rows.map((r) => r.name),
    );
    const dir = path.join(__dirname, "migrations");
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = fs.readFileSync(path.join(dir, file), "utf8");
      log(`→ ${file}`);
      await client.query("begin");
      try {
        await client.query(sql);
        await client.query(`insert into schema_migrations (name) values ($1)`, [file]);
        await client.query("commit");
        applied.push(file);
      } catch (err) {
        await client.query("rollback");
        throw new Error(`Migratie ${file} mislukt: ${(err as Error).message}`);
      }
    }
    log(applied.length ? `✓ ${applied.length} migratie(s) uitgevoerd` : "✓ Database is al up-to-date");
    return applied;
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL ontbreekt. Zet hem in .env.local (zie .env.example).");
    process.exit(1);
  }
  migrate(url).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
