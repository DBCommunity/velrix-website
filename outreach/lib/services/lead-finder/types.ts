/** Ruwe plaats zoals de Places API (New) hem teruggeeft (alleen de velden die we opvragen). */
export interface RawPlace {
  id: string;
  displayName?: { text: string; languageCode?: string };
  formattedAddress?: string;
  addressComponents?: { longText: string; shortText: string; types: string[] }[];
  location?: { latitude: number; longitude: number };
  websiteUri?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  googleMapsUri?: string;
  rating?: number;
  userRatingCount?: number;
  businessStatus?: "OPERATIONAL" | "CLOSED_TEMPORARILY" | "CLOSED_PERMANENTLY" | string;
  primaryType?: string;
  primaryTypeDisplayName?: { text: string };
  types?: string[];
  regularOpeningHours?: { weekdayDescriptions?: string[] };
}

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface TextSearchParams {
  query: string;
  center: GeoPoint;
  radiusMeters: number;
  pageSize: number;
  pageToken?: string;
}

export interface TextSearchResult {
  places: RawPlace[];
  nextPageToken?: string;
}

/** Abstractie zodat tests en demo-modus geen echte API aanroepen. */
export interface PlacesClient {
  readonly kind: "google" | "demo" | "test";
  geocode(location: string): Promise<GeoPoint & { formattedAddress?: string }>;
  textSearch(params: TextSearchParams): Promise<TextSearchResult>;
}

/** Genormaliseerde lead, klaar om te controleren/scoren/op te slaan. */
export interface NormalizedLead {
  business_name: string;
  category: string;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  phone_normalized: string | null;
  website: string | null;
  website_domain: string | null;
  google_place_id: string;
  google_maps_url: string | null;
  rating: number | null;
  review_count: number | null;
  business_status: string | null;
  opening_hours: Record<string, string> | null;
  primary_type: string | null;
  distance_km: number | null;
  source: "google_places" | "demo" | "test";
}
