import type { PoolClient } from "pg";
import { getPool, query, queryOne } from "@/lib/db";
import type { NormalizedLead } from "@/lib/services/lead-finder/types";

export type RunStatus = "searching" | "processing" | "completed" | "failed" | "cancelled";

export interface DiscoveryRun {
  id: string;
  status: RunStatus;
  demo: boolean;
  location: string;
  latitude: number | null;
  longitude: number | null;
  radius_km: number;
  categories: string[];
  max_results: number;
  max_website_checks: number;
  places_requests: number;
  estimated_cost_usd: string;
  found: number;
  new_count: number;
  duplicates: number;
  no_website: number;
  poor_website: number;
  good_website: number;
  needs_review: number;
  website_checks: number;
  errors: number;
  skipped_closed: number;
  outside_radius: number;
  error: string | null;
  started_at: string;
  completed_at: string | null;
  updated_at: string;
}

export interface RunProgress extends DiscoveryRun {
  pending: number;
  processed: number;
  total_candidates: number;
}

export interface Candidate {
  id: string;
  run_id: string;
  place_id: string;
  payload: NormalizedLead;
  status: string;
  company_id: string | null;
  attempts: number;
}

export type CounterKey =
  | "found" | "new_count" | "duplicates" | "no_website" | "poor_website" | "good_website"
  | "needs_review" | "website_checks" | "errors" | "skipped_closed" | "outside_radius" | "places_requests";

export type RunCounters = Partial<Record<CounterKey, number>>;

export async function createRun(input: {
  demo: boolean;
  location: string;
  latitude: number | null;
  longitude: number | null;
  radius_km: number;
  categories: string[];
  max_results: number;
  max_website_checks: number;
  estimated_cost_usd: number;
}): Promise<DiscoveryRun> {
  const row = await queryOne<DiscoveryRun>(
    `insert into discovery_runs (demo, location, latitude, longitude, radius_km, categories, max_results,
        max_website_checks, estimated_cost_usd)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
    [
      input.demo, input.location, input.latitude, input.longitude, input.radius_km, input.categories,
      input.max_results, input.max_website_checks, input.estimated_cost_usd,
    ],
  );
  return row!;
}

/** Een run die "bezig" is maar al 10 minuten niets deed, telt niet meer als actief. */
export async function getActiveRun(): Promise<DiscoveryRun | null> {
  return queryOne<DiscoveryRun>(
    `select * from discovery_runs
      where status in ('searching','processing') and updated_at > now() - interval '10 minutes'
      order by started_at desc limit 1`,
  );
}

export async function getRun(id: string): Promise<DiscoveryRun | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return queryOne<DiscoveryRun>(`select * from discovery_runs where id = $1`, [id]);
}

export async function getRunProgress(id?: string | null): Promise<RunProgress | null> {
  const run = id
    ? await getRun(id)
    : await queryOne<DiscoveryRun>(`select * from discovery_runs order by started_at desc limit 1`);
  if (!run) return null;
  const counts = await queryOne<{ pending: string; total: string }>(
    `select count(*) filter (where status in ('pending','processing')) as pending,
            count(*) filter (where status <> 'duplicate' or attempts > 0) as total
       from discovery_candidates where run_id = $1`,
    [run.id],
  );
  const pending = Number(counts?.pending ?? 0);
  const total = Number(counts?.total ?? 0);
  return { ...run, pending, total_candidates: total, processed: total - pending };
}

export async function listRuns(limit = 10): Promise<DiscoveryRun[]> {
  return query<DiscoveryRun>(`select * from discovery_runs order by started_at desc limit $1`, [limit]);
}

export async function updateRun(
  id: string,
  fields: Partial<Pick<DiscoveryRun, "status" | "error" | "latitude" | "longitude">> & { completed?: boolean },
  increments: RunCounters = {},
  client?: PoolClient,
): Promise<DiscoveryRun> {
  const sets: string[] = [];
  const params: unknown[] = [id];
  for (const [k, v] of Object.entries(fields)) {
    if (k === "completed") continue;
    params.push(v);
    sets.push(`${k} = $${params.length}`);
  }
  if (fields.completed) sets.push(`completed_at = now()`);
  for (const [k, v] of Object.entries(increments)) {
    if (!v) continue;
    params.push(v);
    sets.push(`${k} = ${k} + $${params.length}`);
  }
  if (!sets.length) sets.push("updated_at = now()");
  const res = await (client ?? getPool()).query<DiscoveryRun>(
    `update discovery_runs set ${sets.join(", ")} where id = $1 returning *`,
    params,
  );
  return res.rows[0];
}

export async function insertCandidates(
  runId: string,
  items: { lead: NormalizedLead; status: "pending" | "duplicate"; companyId?: string | null }[],
): Promise<void> {
  if (!items.length) return;
  const values: string[] = [];
  const params: unknown[] = [runId];
  for (const it of items) {
    params.push(it.lead.google_place_id, JSON.stringify(it.lead), it.status, it.companyId ?? null);
    const n = params.length;
    values.push(`($1, $${n - 3}, $${n - 2}, $${n - 1}, $${n})`);
  }
  await query(
    `insert into discovery_candidates (run_id, place_id, payload, status, company_id)
     values ${values.join(", ")} on conflict (run_id, place_id) do nothing`,
    params,
  );
}

/**
 * Claimt de volgende batch kandidaten. "for update skip locked" zorgt ervoor dat
 * twee gelijktijdige verwerkers (bijv. twee tabbladen) nooit hetzelfde bedrijf oppakken.
 */
export async function claimCandidates(runId: string, limit: number): Promise<Candidate[]> {
  return query<Candidate>(
    `update discovery_candidates set status = 'processing', attempts = attempts + 1
      where id in (
        select id from discovery_candidates
         where run_id = $1
           and (status = 'pending' or (status = 'processing' and updated_at < now() - interval '3 minutes'))
         order by created_at, id
         limit $2
         for update skip locked)
      returning *`,
    [runId, limit],
  );
}

export async function finishCandidate(
  id: string,
  status: "imported" | "duplicate" | "error" | "pending",
  companyId: string | null,
  error: string | null = null,
): Promise<void> {
  await query(`update discovery_candidates set status = $2, company_id = $3, error = $4 where id = $1`, [
    id, status, companyId, error,
  ]);
}

export async function countOpenCandidates(runId: string): Promise<number> {
  const row = await queryOne<{ n: string }>(
    `select count(*) as n from discovery_candidates where run_id = $1 and status in ('pending','processing')`,
    [runId],
  );
  return Number(row?.n ?? 0);
}

export async function listRunErrors(runId: string): Promise<{ place_id: string; name: string; error: string }[]> {
  return query(
    `select place_id, payload->>'business_name' as name, error from discovery_candidates
      where run_id = $1 and status = 'error' order by updated_at desc limit 50`,
    [runId],
  );
}
