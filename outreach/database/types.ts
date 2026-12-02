import type { CompanyStatus, WebsiteStatus } from "@/lib/statuses";
import type { ContactClassification, LegalForm } from "@/lib/services/compliance/contact-classifier";

export interface Company {
  id: string;
  slug: string;
  business_name: string;
  category: string | null;
  description: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  country: string;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  email: string | null;
  email_source: string | null;
  existing_website: string | null;
  website_status: WebsiteStatus;
  website_quality_score: number | null;
  website_check: unknown;
  lead_score: number | null;
  lead_score_reasons: { points: number; reason: string }[] | null;
  website_check_status: "not_checked" | "ok" | "unreachable" | "error" | "social" | "skipped";
  website_check_reason: string | null;
  website_domain: string | null;
  phone_normalized: string | null;
  contact_classification: ContactClassification;
  contact_classification_reasons: string[];
  legal_form: LegalForm;
  business_status: string | null;
  distance_km: string | null;
  discovery_run_id: string | null;
  last_checked_at: string | null;
  selection_reason: string | null;
  google_place_id: string | null;
  google_maps_url: string | null;
  kvk_number: string | null;
  opening_hours: Record<string, string> | null;
  rating: string | null;
  review_count: number | null;
  social_links: Record<string, string>;
  extra: Record<string, unknown>;
  source: string;
  source_ref: string | null;
  status: CompanyStatus;
  status_reason: string | null;
  do_not_contact: boolean;
  approved_at: string | null;
  dedupe_key: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/** Rij in de lead-tabel: bedrijf + laatste website/outreach. */
export interface CompanyListRow extends Company {
  preview_url: string | null;
  website_build_status: string | null;
  outreach_status: string | null;
  outreach_sent_at: string | null;
}

export interface Website {
  id: string;
  company_id: string;
  slug: string;
  preview_url: string | null;
  production_url: string | null;
  status: string;
  template: string | null;
  content: unknown;
  qa_report: unknown;
  revision_count: number;
  repair_attempts: number;
  error: string | null;
  generated_at: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Outreach {
  id: string;
  company_id: string;
  website_id: string | null;
  kind: "initial" | "follow_up";
  email: string;
  subject: string;
  body: string;
  status: string;
  sent_at: string | null;
  opened: boolean;
  opened_at: string | null;
  clicked: boolean;
  clicked_at: string | null;
  replied: boolean;
  replied_at: string | null;
  error: string | null;
  superseded: boolean;
  created_at: string;
}

export interface Settings {
  location: string;
  latitude: number | null;
  longitude: number | null;
  search_radius_km: number;
  categories: string[];
  price_cents: number;
  currency: string;
  maintenance_offer_enabled: boolean;
  maintenance_price_cents: number | null;
  maintenance_interval: "month" | "year";
  email_sender_name: string;
  email_sender_address: string;
  email_reply_to: string;
  sender_company_name: string;
  sender_phone: string;
  sender_kvk_number: string;
  sender_address: string;
  daily_limit: number;
  preview_base_url: string;
  auto_send_enabled: boolean;
  max_leads_per_search: number;
  max_website_checks_per_run: number;
  places_cost_per_1000_usd: string;
  geocoded_location: string | null;
  ai_model: string;
  track_clicks: boolean;
  track_opens: boolean;
  max_generations_per_day: number;
  updated_at: string;
}

export interface OptOut {
  id: string;
  email: string | null;
  domain: string | null;
  company_id: string | null;
  company_name?: string | null;
  reason: string | null;
  source: string;
  created_at: string;
}

export interface ActivityEntry {
  id: string;
  company_id: string | null;
  type: string;
  message: string;
  data: unknown;
  created_at: string;
}

export interface Sale {
  id: string;
  company_id: string;
  kind: string;
  amount_cents: number;
  currency: string;
  sold_at: string;
  cancelled_at: string | null;
  billing_interval?: "once" | "month" | "year";
}
