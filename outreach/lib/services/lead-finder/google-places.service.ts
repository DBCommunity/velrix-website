/**
 * Google Places API (New) — Text Search.
 * Docs: https://developers.google.com/maps/documentation/places/web-service/text-search
 *
 * - API-key alleen server-side via GOOGLE_PLACES_API_KEY (nooit in de browser).
 * - Field mask beperkt de opgevraagde velden (en dus de kosten).
 * - Retries met exponential backoff bij 429/5xx; duidelijke fout bij 4xx.
 * - Minimaal interval tussen aanroepen om rate limits te respecteren.
 */
import { AppError } from "@/lib/errors";
import { ConfigError } from "@/lib/env";
import { ExternalApiError, parseRetryAfter, sleep, withRetry } from "../util/retry";
import type { GeoPoint, PlacesClient, TextSearchParams, TextSearchResult } from "./types";

const ENDPOINT = "https://places.googleapis.com/v1/places:searchText";

export const SEARCH_FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.addressComponents",
  "places.location",
  "places.websiteUri",
  "places.nationalPhoneNumber",
  "places.internationalPhoneNumber",
  "places.googleMapsUri",
  "places.rating",
  "places.userRatingCount",
  "places.businessStatus",
  "places.primaryType",
  "places.primaryTypeDisplayName",
  "places.types",
  "places.regularOpeningHours.weekdayDescriptions",
  "nextPageToken",
].join(",");

const GEOCODE_FIELD_MASK = "places.location,places.formattedAddress";

/** Places API accepteert maximaal 50 km als bias-radius. */
export const MAX_BIAS_RADIUS_M = 50_000;

export interface GooglePlacesOptions {
  apiKey?: string;
  minIntervalMs?: number;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  endpoint?: string;
}

export class GooglePlacesClient implements PlacesClient {
  readonly kind = "google" as const;
  private apiKey: string;
  private lastCall = 0;
  private minIntervalMs: number;
  private fetchFn: typeof fetch;
  private sleepFn: (ms: number) => Promise<void>;
  private endpoint: string;
  /** Aantal daadwerkelijk verstuurde (factureerbare) requests. */
  requestCount = 0;

  constructor(opts: GooglePlacesOptions = {}) {
    const key = opts.apiKey ?? process.env.GOOGLE_PLACES_API_KEY;
    if (!key) {
      throw new ConfigError(
        "GOOGLE_PLACES_API_KEY ontbreekt. Zet hem in .env.local (zie README → Fase 2 setup) of gebruik DEMO_MODE=true.",
      );
    }
    this.apiKey = key;
    this.minIntervalMs = opts.minIntervalMs ?? 250;
    this.fetchFn = opts.fetchFn ?? fetch;
    this.sleepFn = opts.sleepFn ?? sleep;
    this.endpoint = opts.endpoint ?? ENDPOINT;
  }

  private async post<T>(body: unknown, fieldMask: string): Promise<T> {
    return withRetry(
      async () => {
        const wait = this.lastCall + this.minIntervalMs - Date.now();
        if (wait > 0) await this.sleepFn(wait);
        this.lastCall = Date.now();
        this.requestCount++;
        const res = await this.fetchFn(this.endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": this.apiKey,
            "X-Goog-FieldMask": fieldMask,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) {
          let detail: { error?: { message?: string; status?: string } } | null = null;
          try {
            detail = await res.json();
          } catch {
            /* geen JSON */
          }
          const msg = detail?.error?.message ?? res.statusText;
          throw new ExternalApiError(
            `Google Places API ${res.status}${detail?.error?.status ? ` ${detail.error.status}` : ""}: ${msg}`,
            res.status,
            parseRetryAfter(res.headers.get("retry-after")),
            detail,
          );
        }
        return (await res.json()) as T;
      },
      { retries: 3, baseDelayMs: 1000, label: "google-places", sleepFn: this.sleepFn },
    ).catch((err) => {
      if (err instanceof ExternalApiError && [400, 401, 403].includes(err.status)) {
        throw new AppError(
          `${err.message}. Controleer of de key klopt, de Places API (New) aan staat en de key-restricties dit toelaten.`,
          502,
          "places_api_error",
        );
      }
      if (err instanceof ExternalApiError) {
        throw new AppError(err.message, 502, "places_api_error");
      }
      throw err;
    });
  }

  async geocode(location: string): Promise<GeoPoint & { formattedAddress?: string }> {
    const data = await this.post<{ places?: { location?: GeoPoint; formattedAddress?: string }[] }>(
      { textQuery: location, languageCode: "nl", regionCode: "NL", pageSize: 1 },
      GEOCODE_FIELD_MASK,
    );
    const first = data.places?.[0];
    if (!first?.location) throw new AppError(`Locatie "${location}" niet gevonden via Google Places.`, 422, "location_not_found");
    return { ...first.location, formattedAddress: first.formattedAddress };
  }

  async textSearch(p: TextSearchParams): Promise<TextSearchResult> {
    const data = await this.post<TextSearchResult>(
      {
        textQuery: p.query,
        languageCode: "nl",
        regionCode: "NL",
        pageSize: Math.max(1, Math.min(20, p.pageSize)),
        ...(p.pageToken ? { pageToken: p.pageToken } : {}),
        locationBias: {
          circle: {
            center: { latitude: p.center.latitude, longitude: p.center.longitude },
            radius: Math.min(MAX_BIAS_RADIUS_M, p.radiusMeters),
          },
        },
      },
      SEARCH_FIELD_MASK,
    );
    return { places: data.places ?? [], nextPageToken: data.nextPageToken };
  }
}
