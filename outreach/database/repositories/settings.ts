import { queryOne } from "@/lib/db";
import type { SettingsInput } from "@/lib/validation";
import type { Settings } from "../types";

export async function getSettings(): Promise<Settings> {
  const row = await queryOne<Settings>(`select * from settings where id = true`);
  if (row) return row;
  // Rij hoort via de migratie te bestaan; maak hem alsnog aan als hij ontbreekt.
  const created = await queryOne<Settings>(
    `insert into settings (id) values (true) on conflict (id) do update set id = true returning *`,
  );
  return created!;
}

export async function updateSettings(input: SettingsInput): Promise<Settings> {
  const row = await queryOne<Settings>(
    `update settings set
        location = $1, latitude = $2, longitude = $3, search_radius_km = $4,
        categories = $5, price_cents = $6, maintenance_offer_enabled = $7,
        maintenance_price_cents = $8, maintenance_interval = $9,
        email_sender_name = $10, email_sender_address = $11, email_reply_to = $12,
        sender_company_name = $13, sender_phone = $14, sender_kvk_number = $15,
        sender_address = $16, daily_limit = $17, preview_base_url = $18
      where id = true
      returning *`,
    [
      input.location,
      input.latitude,
      input.longitude,
      input.search_radius_km,
      input.categories,
      input.price_cents,
      input.maintenance_offer_enabled,
      input.maintenance_price_cents,
      input.maintenance_interval,
      input.email_sender_name,
      input.email_sender_address,
      input.email_reply_to,
      input.sender_company_name,
      input.sender_phone,
      input.sender_kvk_number,
      input.sender_address,
      input.daily_limit,
      input.preview_base_url.replace(/\/+$/, ""),
    ],
  );
  return row!;
}
