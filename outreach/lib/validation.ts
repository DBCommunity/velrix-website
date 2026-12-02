import { z } from "zod";
import { LEGAL_FORMS } from "./services/compliance/contact-classifier";
import { COMPANY_STATUSES, WEBSITE_STATUSES } from "./statuses";

const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

const optionalText = (max = 500) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional());

const optionalUrl = z.preprocess(
  (v) => {
    const s = emptyToNull(v);
    if (typeof s === "string" && !/^https?:\/\//i.test(s)) return `https://${s.trim()}`;
    return s;
  },
  z.string().trim().url("Ongeldige URL").max(500).nullable().optional(),
);

const optionalEmail = z.preprocess(
  (v) => (typeof v === "string" ? emptyToNull(v.trim().toLowerCase()) : v),
  z.string().email("Ongeldig e-mailadres").max(254).nullable().optional(),
);

export const openingHoursSchema = z
  .record(z.string(), z.string().max(100))
  .nullable()
  .optional();

export const companyInputSchema = z
  .object({
    business_name: z.string().trim().min(2, "Bedrijfsnaam is verplicht").max(200),
    category: optionalText(100),
    description: optionalText(2000),
    address: optionalText(300),
    postal_code: optionalText(20),
    city: optionalText(100),
    phone: optionalText(40),
    email: optionalEmail,
    email_source: optionalUrl,
    existing_website: optionalUrl,
    website_status: z.enum(WEBSITE_STATUSES).optional(),
    google_maps_url: optionalUrl,
    google_place_id: optionalText(200),
    kvk_number: optionalText(20),
    opening_hours: openingHoursSchema,
    rating: z.preprocess(emptyToNull, z.coerce.number().min(0).max(5).nullable().optional()),
    review_count: z.preprocess(
      emptyToNull,
      z.coerce.number().int().min(0).nullable().optional(),
    ),
    social_links: z.record(z.string(), z.string().url()).optional(),
    legal_form: z.enum(LEGAL_FORMS).optional(),
    source: z.string().trim().min(1).max(50).default("manual"),
    source_ref: optionalText(500),
    notes: optionalText(5000),
  })
  .superRefine((val, ctx) => {
    // Een e-mailadres mag alleen gebruikt worden als we weten waar het publiek staat.
    if (val.email && !val.email_source) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["email_source"],
        message:
          "Geef de publieke bron (URL) van het e-mailadres op — alleen publiek gepubliceerde zakelijke adressen zijn toegestaan.",
      });
    }
  });

export type CompanyInput = z.infer<typeof companyInputSchema>;

/** Bij updaten zijn alle velden optioneel. */
export const companyUpdateSchema = z.object({
  business_name: z.string().trim().min(2).max(200).optional(),
  category: optionalText(100),
  description: optionalText(2000),
  address: optionalText(300),
  postal_code: optionalText(20),
  city: optionalText(100),
  phone: optionalText(40),
  email: optionalEmail,
  email_source: optionalUrl,
  existing_website: optionalUrl,
  website_status: z.enum(WEBSITE_STATUSES).optional(),
  google_maps_url: optionalUrl,
  kvk_number: optionalText(20),
  opening_hours: openingHoursSchema,
  rating: z.preprocess(emptyToNull, z.coerce.number().min(0).max(5).nullable().optional()),
  review_count: z.preprocess(emptyToNull, z.coerce.number().int().min(0).nullable().optional()),
  legal_form: z.enum(LEGAL_FORMS).optional(),
  notes: optionalText(5000),
});
export type CompanyUpdate = z.infer<typeof companyUpdateSchema>;

export const statusChangeSchema = z.object({
  status: z.enum(COMPANY_STATUSES),
  reason: optionalText(1000),
});

export const settingsSchema = z.object({
  location: z.string().trim().min(2, "Locatie is verplicht").max(200),
  // Optioneel: wordt anders automatisch bepaald uit de locatie (Fase 2).
  latitude: z.preprocess(emptyToNull, z.coerce.number().min(-90).max(90).nullable().optional()),
  longitude: z.preprocess(emptyToNull, z.coerce.number().min(-180).max(180).nullable().optional()),
  search_radius_km: z.coerce.number().int().min(1).max(200),
  categories: z.array(z.string().trim().min(2).max(60)).min(1).max(60),
  price_cents: z.coerce.number().int().min(0).max(10_000_000),
  maintenance_offer_enabled: z.boolean(),
  maintenance_price_cents: z.preprocess(
    emptyToNull,
    z.coerce.number().int().min(0).max(10_000_000).nullable(),
  ),
  maintenance_interval: z.enum(["month", "year"]),
  email_sender_name: z.string().trim().max(100),
  email_sender_address: z.union([z.literal(""), z.string().trim().email("Ongeldig afzenderadres")]),
  email_reply_to: z.union([z.literal(""), z.string().trim().email("Ongeldig reply-to-adres")]),
  sender_company_name: z.string().trim().max(150),
  sender_phone: z.string().trim().max(40),
  sender_kvk_number: z.string().trim().max(20),
  sender_address: z.string().trim().max(300),
  daily_limit: z.coerce.number().int().min(0).max(500),
  preview_base_url: z.union([z.literal(""), z.string().trim().url("Ongeldige URL")]),
  max_leads_per_search: z.coerce.number().int().min(1).max(500),
  max_website_checks_per_run: z.coerce.number().int().min(0).max(500),
  places_cost_per_1000_usd: z.coerce.number().min(0).max(1000),
  ai_model: z.string().trim().regex(/^claude-[a-z0-9.-]+$/, "Ongeldige model-ID").max(60).default("claude-opus-5-5"),
  max_generations_per_day: z.coerce.number().int().min(0).max(500).default(20),
  track_clicks: z.boolean().default(true),
  track_opens: z.boolean().default(false),
});

export const discoverSchema = z.object({
  location: z.string().trim().min(2, "Locatie is verplicht").max(200),
  radius_km: z.coerce.number().int().min(1).max(200),
  category: z.preprocess(emptyToNull, z.string().trim().min(2).max(60).nullable().optional()),
  max_results: z.coerce.number().int().min(1).max(500),
});
export type DiscoverInput = z.infer<typeof discoverSchema>;
export type SettingsInput = z.infer<typeof settingsSchema>;

export const optOutSchema = z
  .object({
    email: optionalEmail,
    domain: z.preprocess(
      (v) => (typeof v === "string" ? emptyToNull(v.trim().toLowerCase().replace(/^www\./, "")) : v),
      z
        .string()
        .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Ongeldig domein")
        .nullable()
        .optional(),
    ),
    company_id: z.string().uuid().nullable().optional(),
    reason: optionalText(500),
    source: z.enum(["manual", "unsubscribe_link", "reply", "complaint", "bounce"]).default("manual"),
  })
  .refine((v) => v.email || v.domain, {
    message: "Vul een e-mailadres of domein in",
    path: ["email"],
  });
export type OptOutInput = z.infer<typeof optOutSchema>;
