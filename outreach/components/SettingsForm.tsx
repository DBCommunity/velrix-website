"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Settings } from "@/database/types";
import { api } from "./api";

export function SettingsForm({ settings, previewBase }: { settings: Settings; previewBase: string }) {
  const router = useRouter();
  const [v, setV] = useState({
    location: settings.location,
    search_radius_km: String(settings.search_radius_km),
    categories: settings.categories.join(", "),
    price_eur: (settings.price_cents / 100).toString(),
    maintenance_offer_enabled: settings.maintenance_offer_enabled,
    maintenance_price_eur:
      settings.maintenance_price_cents !== null ? (settings.maintenance_price_cents / 100).toString() : "",
    maintenance_interval: settings.maintenance_interval,
    email_sender_name: settings.email_sender_name,
    email_sender_address: settings.email_sender_address,
    email_reply_to: settings.email_reply_to,
    sender_company_name: settings.sender_company_name,
    sender_phone: settings.sender_phone,
    sender_kvk_number: settings.sender_kvk_number,
    sender_address: settings.sender_address,
    daily_limit: String(settings.daily_limit),
    preview_base_url: settings.preview_base_url,
    max_leads_per_search: String(settings.max_leads_per_search),
    max_website_checks_per_run: String(settings.max_website_checks_per_run),
    places_cost_per_1000_usd: String(settings.places_cost_per_1000_usd),
    ai_model: settings.ai_model,
    max_generations_per_day: String(settings.max_generations_per_day),
    track_clicks: settings.track_clicks,
    track_opens: settings.track_opens,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const set = (k: keyof typeof v, value: string | boolean) => setV((s) => ({ ...s, [k]: value }));
  const euroToCents = (s: string) => Math.round(Number(s.replace(",", ".")) * 100);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api("/api/settings", {
        method: "PUT",
        json: {
          location: v.location,
          search_radius_km: v.search_radius_km,
          categories: v.categories.split(",").map((c) => c.trim()).filter(Boolean),
          price_cents: euroToCents(v.price_eur),
          maintenance_offer_enabled: v.maintenance_offer_enabled,
          maintenance_price_cents: v.maintenance_price_eur ? euroToCents(v.maintenance_price_eur) : null,
          maintenance_interval: v.maintenance_interval,
          email_sender_name: v.email_sender_name,
          email_sender_address: v.email_sender_address,
          email_reply_to: v.email_reply_to,
          sender_company_name: v.sender_company_name,
          sender_phone: v.sender_phone,
          sender_kvk_number: v.sender_kvk_number,
          sender_address: v.sender_address,
          daily_limit: v.daily_limit,
          preview_base_url: v.preview_base_url,
          max_leads_per_search: v.max_leads_per_search,
          max_website_checks_per_run: v.max_website_checks_per_run,
          places_cost_per_1000_usd: v.places_cost_per_1000_usd.replace(",", "."),
          ai_model: v.ai_model,
          max_generations_per_day: v.max_generations_per_day,
          track_clicks: v.track_clicks,
          track_opens: v.track_opens,
        },
      });
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const input = (k: keyof typeof v, label: string, opts: { type?: string; hint?: string; step?: string } = {}) => (
    <div>
      <label htmlFor={k} className="label">
        {label}
      </label>
      <input
        id={k}
        type={opts.type ?? "text"}
        step={opts.step}
        className="input"
        value={v[k] as string}
        onChange={(e) => set(k, e.target.value)}
      />
      {opts.hint && <p className="hint">{opts.hint}</p>}
    </div>
  );

  return (
    <form onSubmit={onSubmit} className="space-y-8">
      <section className="card space-y-4 p-6">
        <h2 className="font-semibold">Zoekgebied</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {input("location", "Locatie (plaats of adres)", { hint: "Middelpunt van de zoektocht naar bedrijven." })}
          {input("search_radius_km", "Zoekradius (km)", { type: "number" })}
        </div>
        <p className="text-xs text-slate-500">
          Coördinaten: {settings.latitude !== null && settings.longitude !== null
            ? `${settings.latitude.toFixed(4)}, ${settings.longitude.toFixed(4)} (automatisch bepaald)`
            : "worden bij de eerste zoekactie automatisch bepaald via Google Places"}
        </p>
        <div>
          <label htmlFor="categories" className="label">
            Categorieën (komma-gescheiden)
          </label>
          <textarea
            id="categories"
            className="input min-h-[80px]"
            value={v.categories}
            onChange={(e) => set("categories", e.target.value)}
          />
        </div>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="font-semibold">Kostenbescherming (lead finder)</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {input("max_leads_per_search", "MAX_LEADS_PER_SEARCH", { type: "number", hint: "Harde limiet per zoekactie (standaard 100)." })}
          {input("max_website_checks_per_run", "MAX_WEBSITE_CHECKS_PER_RUN", { type: "number", hint: "Max. websites die per zoekactie bezocht worden." })}
          {input("places_cost_per_1000_usd", "Prijs per 1.000 Places-requests ($)", { type: "number", step: "0.01", hint: "Alleen voor de kostenschatting. Controleer de actuele Google-prijs." })}
        </div>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="font-semibold">Websitegenerator (AI)</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {input("ai_model", "Claude-model", { hint: "Standaard claude-opus-5-5." })}
          {input("max_generations_per_day", "Max. AI-generaties per dag", { type: "number", hint: "Elke poging telt, ook reparaties. Kostenbescherming." })}
        </div>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="font-semibold">Prijs</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {input("price_eur", "Verkoopprijs website (€, eenmalig)", { type: "number", step: "0.01" })}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={v.maintenance_offer_enabled}
            onChange={(e) => set("maintenance_offer_enabled", e.target.checked)}
          />
          Onderhoud/hosting als aparte, optionele dienst aanbieden
        </label>
        {v.maintenance_offer_enabled && (
          <div className="grid gap-4 sm:grid-cols-2">
            {input("maintenance_price_eur", "Prijs onderhoud/hosting (€)", { type: "number", step: "0.01" })}
            <div>
              <label htmlFor="maintenance_interval" className="label">
                Per
              </label>
              <select
                id="maintenance_interval"
                className="input"
                value={v.maintenance_interval}
                onChange={(e) => set("maintenance_interval", e.target.value)}
              >
                <option value="month">maand</option>
                <option value="year">jaar</option>
              </select>
            </div>
          </div>
        )}
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="font-semibold">Afzender &amp; e-mail</h2>
        <p className="text-sm text-slate-500">
          Deze gegevens komen onder elke verkoopmail. Een herkenbare afzender met bedrijfsnaam, adres en KvK is
          verplicht voor zakelijke e-mail.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {input("email_sender_name", "Naam afzender", { hint: "Bijv. Daniël" })}
          {input("email_sender_address", "Afzenderadres", { type: "email", hint: "Op je eigen, geverifieerde domein." })}
          {input("email_reply_to", "Reply-to adres", { type: "email" })}
          {input("sender_company_name", "Jouw bedrijfsnaam")}
          {input("sender_phone", "Jouw telefoonnummer", { type: "tel" })}
          {input("sender_kvk_number", "Jouw KvK-nummer")}
          {input("sender_address", "Jouw vestigingsadres")}
          <div className="space-y-2 sm:col-span-2">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={v.track_clicks} onChange={(e) => set("track_clicks", e.target.checked)} />
              <span>Kliks op de voorbeeldlink meten (via een eigen doorverwijzing; linkscanners worden uitgefilterd).</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={v.track_opens} onChange={(e) => set("track_opens", e.target.checked)} />
              <span>
                Opens meten met een trackingpixel. <strong>Standaard uit:</strong> onder de ePrivacy-regels is daarvoor in principe
                toestemming nodig, en Apple Mail geeft veel valse opens.
              </span>
            </label>
          </div>
          {input("daily_limit", "Max. e-mails per dag", { type: "number", hint: "Standaard 10. Rustig opbouwen beschermt je domeinreputatie." })}
          <div>
            <span className="label">Preview-URL&apos;s</span>
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{previewBase}/&lt;bedrijf&gt;</p>
            <p className="hint">Eigen (sub)domein instellen via de env-variabele PREVIEW_BASE_URL (zie README).</p>
          </div>
        </div>
      </section>

      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {saved && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">Instellingen opgeslagen.</p>}
      <button type="submit" className="btn-primary" disabled={busy}>
        {busy ? "Opslaan…" : "Instellingen opslaan"}
      </button>
    </form>
  );
}
