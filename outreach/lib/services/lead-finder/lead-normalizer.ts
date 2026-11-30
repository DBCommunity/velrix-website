/**
 * Zet een ruwe Places-resultaat om naar een schone lead. Alleen bruikbare,
 * daadwerkelijk aanwezige informatie wordt overgenomen — niets wordt verzonnen.
 */
import { dedupeDomain } from "../website-checker/website-checker.service";
import type { GeoPoint, NormalizedLead, RawPlace } from "./types";

const DAY_MAP: Record<string, string> = {
  maandag: "maandag", dinsdag: "dinsdag", woensdag: "woensdag", donderdag: "donderdag",
  vrijdag: "vrijdag", zaterdag: "zaterdag", zondag: "zondag",
  monday: "maandag", tuesday: "dinsdag", wednesday: "woensdag", thursday: "donderdag",
  friday: "vrijdag", saturday: "zaterdag", sunday: "zondag",
};

export function normalizeName(name: string): string {
  return name.replace(/\s+/g, " ").replace(/^[\s|·•-]+|[\s|·•-]+$/g, "").trim();
}

/** "0294 - 12 34 56" / "+31 294 123456" → "+31294123456" */
export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (digits.startsWith("0")) digits = `+31${digits.slice(1)}`;
  if (!digits.startsWith("+")) digits = `+${digits}`;
  return /^\+\d{8,15}$/.test(digits) ? digits : null;
}

const TRACKING_PARAMS = /^(utm_|gclid|fbclid|y_source|mc_|_ga)/i;

/** Haalt tracking-parameters weg (Google voegt vaak ?utm_source=... toe). */
export function cleanWebsiteUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    for (const key of [...u.searchParams.keys()]) if (TRACKING_PARAMS.test(key)) u.searchParams.delete(key);
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function component(place: RawPlace, type: string): string | null {
  return place.addressComponents?.find((c) => c.types.includes(type))?.longText ?? null;
}

export function parseOpeningHours(descriptions: string[] | undefined): Record<string, string> | null {
  if (!descriptions?.length) return null;
  const out: Record<string, string> = {};
  for (const line of descriptions) {
    const m = /^([^:]+):\s*(.+)$/.exec(line.trim());
    if (!m) continue;
    const day = DAY_MAP[m[1].trim().toLowerCase()];
    if (day) out[day] = m[2].replace(/ | /g, " ").trim();
  }
  return Object.keys(out).length ? out : null;
}

export function normalizePlace(
  place: RawPlace,
  ctx: { category: string; center: GeoPoint | null; source: NormalizedLead["source"] },
): NormalizedLead | null {
  const name = normalizeName(place.displayName?.text ?? "");
  if (!place.id || name.length < 2) return null;

  const route = component(place, "route");
  const number = component(place, "street_number");
  const address = route ? `${route}${number ? ` ${number}` : ""}` : null;
  const postal = component(place, "postal_code")?.replace(/\s+/g, " ").toUpperCase() ?? null;
  const city = component(place, "locality") ?? component(place, "postal_town") ?? component(place, "administrative_area_level_2");
  const phone = place.nationalPhoneNumber ?? place.internationalPhoneNumber ?? null;
  const website = cleanWebsiteUrl(place.websiteUri);
  const location = place.location ?? null;

  return {
    business_name: name,
    category: ctx.category.toLowerCase(),
    address,
    postal_code: postal,
    city,
    latitude: location?.latitude ?? null,
    longitude: location?.longitude ?? null,
    phone,
    phone_normalized: normalizePhone(phone),
    website,
    website_domain: dedupeDomain(website),
    google_place_id: place.id,
    google_maps_url: place.googleMapsUri ?? null,
    rating: typeof place.rating === "number" ? Math.round(place.rating * 10) / 10 : null,
    review_count: typeof place.userRatingCount === "number" ? place.userRatingCount : null,
    business_status: place.businessStatus ?? null,
    opening_hours: parseOpeningHours(place.regularOpeningHours?.weekdayDescriptions),
    primary_type: place.primaryType ?? null,
    distance_km: location && ctx.center ? Math.round(haversineKm(ctx.center, location) * 100) / 100 : null,
    source: ctx.source,
  };
}
