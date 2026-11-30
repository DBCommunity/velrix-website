/**
 * Voorkomt dubbele leads. Volgorde van sleutels (sterk → zwak):
 * 1. Google Place ID
 * 2. Telefoonnummer (genormaliseerd)
 * 3. Website-domein (niet voor social/platform-domeinen)
 * 4. Genormaliseerde bedrijfsnaam + postcode/plaats (dedupe_key)
 */
import type { PoolClient } from "pg";
import { getPool } from "@/lib/db";
import { dedupeKey } from "@/lib/slug";
import type { NormalizedLead } from "./types";

export type DuplicateReason = "place_id" | "phone" | "domain" | "name_address";

export interface DuplicateMatch {
  companyId: string;
  reason: DuplicateReason;
}

type Keys = Pick<NormalizedLead, "google_place_id" | "phone_normalized" | "website_domain" | "business_name" | "postal_code" | "city">;

export async function findDuplicate(lead: Partial<Keys> & { business_name: string }, client?: PoolClient): Promise<DuplicateMatch | null> {
  const db = client ?? getPool();
  const key = dedupeKey(lead.business_name, lead.postal_code, lead.city);
  const { rows } = await db.query<{ id: string; reason: DuplicateReason }>(
    `select id, case
              when $1::text is not null and google_place_id = $1 then 'place_id'
              when $2::text is not null and phone_normalized = $2 then 'phone'
              when $3::text is not null and website_domain = $3 then 'domain'
              else 'name_address' end as reason
       from companies
      where ($1::text is not null and google_place_id = $1)
         or ($2::text is not null and phone_normalized = $2)
         or ($3::text is not null and website_domain = $3)
         or dedupe_key = $4
      order by (google_place_id = $1) desc nulls last
      limit 1`,
    [lead.google_place_id ?? null, lead.phone_normalized ?? null, lead.website_domain ?? null, key],
  );
  return rows[0] ? { companyId: rows[0].id, reason: rows[0].reason } : null;
}

/** Ontdubbelen binnen één zoekresultaat (zelfde bedrijf onder meerdere categorieën). */
export function dedupeInMemory<T extends Keys>(leads: T[]): { unique: T[]; duplicates: number } {
  const seen = new Set<string>();
  const unique: T[] = [];
  let duplicates = 0;
  for (const l of leads) {
    const keys = [
      `p:${l.google_place_id}`,
      l.phone_normalized && `t:${l.phone_normalized}`,
      l.website_domain && `d:${l.website_domain}`,
      `n:${dedupeKey(l.business_name, l.postal_code, l.city)}`,
    ].filter(Boolean) as string[];
    if (keys.some((k) => seen.has(k))) {
      duplicates++;
      continue;
    }
    keys.forEach((k) => seen.add(k));
    unique.push(l);
  }
  return { unique, duplicates };
}
