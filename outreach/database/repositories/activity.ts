import type { PoolClient } from "pg";
import { getPool, query } from "@/lib/db";
import type { ActivityEntry } from "../types";

export async function logActivity(
  companyId: string | null,
  type: string,
  message: string,
  data?: unknown,
  client?: PoolClient,
): Promise<void> {
  const runner = client ?? getPool();
  await runner.query(
    `insert into activity_log (company_id, type, message, data) values ($1, $2, $3, $4)`,
    [companyId, type, message, data === undefined ? null : JSON.stringify(data)],
  );
}

export async function listActivity(companyId: string, limit = 50): Promise<ActivityEntry[]> {
  return query<ActivityEntry>(
    `select id::text, company_id, type, message, data, created_at
       from activity_log where company_id = $1
      order by created_at desc, id desc limit $2`,
    [companyId, limit],
  );
}
