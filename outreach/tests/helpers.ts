import { Client } from "pg";
import { migrate } from "@/database/migrate";

/** Leeg schema + alle migraties: elke testsuite start schoon. */
export async function resetDatabase(): Promise<void> {
  const url = process.env.DATABASE_URL!;
  if (!/test/.test(url)) throw new Error("Weiger tests te draaien op een niet-test database: " + url);
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query(`drop schema public cascade; create schema public;`);
  await c.end();
  await migrate(url, () => {});
}
