import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { requireEnv } from "./env";

/**
 * Eén gedeelde connection pool (ook over hot-reloads heen in development).
 * Werkt met lokale PostgreSQL én Supabase (gebruik op Vercel de transaction
 * pooler-URL, poort 6543 — we gebruiken geen named prepared statements).
 */
const globalForPg = globalThis as unknown as { __lwoPool?: Pool };

export function getPool(): Pool {
  if (!globalForPg.__lwoPool) {
    const connectionString = requireEnv("DATABASE_URL");
    const ssl =
      process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined;
    globalForPg.__lwoPool = new Pool({
      connectionString,
      ssl,
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalForPg.__lwoPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await getPool().query<T>(text, params);
  return res.rows;
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

/** Voert fn uit binnen één transactie; rollback bij een fout. */
export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (globalForPg.__lwoPool) {
    await globalForPg.__lwoPool.end();
    globalForPg.__lwoPool = undefined;
  }
}
