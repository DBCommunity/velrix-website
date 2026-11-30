"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Company } from "@/database/types";
import { LEGAL_FORMS, LEGAL_FORM_LABELS } from "@/lib/services/compliance/contact-classifier";
import { WEBSITE_STATUSES, WEBSITE_STATUS_LABELS } from "@/lib/statuses";
import { api } from "./api";

const DAYS = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"];

type Field = {
  name: keyof Company;
  label: string;
  type?: string;
  hint?: string;
  wide?: boolean;
};

const FIELDS: Field[] = [
  { name: "business_name", label: "Bedrijfsnaam *" },
  { name: "category", label: "Categorie", hint: "Bijv. kapper, garage, restaurant" },
  { name: "address", label: "Adres (straat + nr.)" },
  { name: "postal_code", label: "Postcode" },
  { name: "city", label: "Plaats" },
  { name: "phone", label: "Telefoon", type: "tel" },
  { name: "email", label: "Zakelijk e-mailadres", type: "email", hint: "Alleen een publiek gepubliceerd zakelijk adres." },
  { name: "email_source", label: "Bron e-mailadres (URL)", hint: "Waar staat dit adres publiek? Verplicht als je een e-mail invult." },
  { name: "existing_website", label: "Huidige website", hint: "Leeg laten als er geen website is." },
  { name: "google_maps_url", label: "Google Maps-link" },
  { name: "kvk_number", label: "KvK-nummer" },
  { name: "rating", label: "Google-beoordeling (0-5)", type: "number" },
  { name: "review_count", label: "Aantal reviews", type: "number" },
  { name: "description", label: "Beschrijving / diensten", wide: true },
  { name: "notes", label: "Interne notities", wide: true },
];

export function CompanyForm({ company }: { company?: Company }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {};
    for (const f of FIELDS) {
      const raw = company?.[f.name];
      v[f.name] = raw === null || raw === undefined ? "" : String(raw);
    }
    v.website_status = company?.website_status ?? "";
    v.legal_form = company?.legal_form ?? "unknown";
    return v;
  });
  const [hours, setHours] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(DAYS.map((d) => [d, ""])),
    ...(company?.opening_hours ?? {}),
  }));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function set(name: string, value: string) {
    setValues((v) => ({ ...v, [name]: value }));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const filledHours = Object.fromEntries(Object.entries(hours).filter(([, v]) => v.trim()));
    const payload: Record<string, unknown> = {
      ...values,
      website_status: values.website_status || undefined,
      opening_hours: Object.keys(filledHours).length ? filledHours : null,
    };
    try {
      if (company) {
        await api(`/api/companies/${company.id}`, { method: "PATCH", json: payload });
        setNotice("Opgeslagen.");
        router.refresh();
        setBusy(false);
      } else {
        const res = await api<{ company: Company; duplicate: boolean }>("/api/companies", {
          method: "POST",
          json: { ...payload, source: "manual" },
        });
        router.push(`/dashboard/leads/${res.company.id}${res.duplicate ? "?duplicate=1" : ""}`);
        router.refresh();
      }
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.name} className={f.wide ? "sm:col-span-2" : ""}>
            <label htmlFor={f.name} className="label">
              {f.label}
            </label>
            {f.wide ? (
              <textarea
                id={f.name}
                className="input min-h-[90px]"
                value={values[f.name]}
                onChange={(e) => set(f.name, e.target.value)}
              />
            ) : (
              <input
                id={f.name}
                type={f.type ?? "text"}
                step={f.name === "rating" ? "0.1" : undefined}
                className="input"
                value={values[f.name]}
                onChange={(e) => set(f.name, e.target.value)}
                required={f.name === "business_name"}
              />
            )}
            {f.hint && <p className="hint">{f.hint}</p>}
          </div>
        ))}
        <div>
          <label htmlFor="website_status" className="label">
            Website-situatie
          </label>
          <select
            id="website_status"
            className="input"
            value={values.website_status}
            onChange={(e) => set("website_status", e.target.value)}
          >
            <option value="">Automatisch bepalen</option>
            {WEBSITE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {WEBSITE_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
          <p className="hint">Wordt automatisch bepaald door de website-checker.</p>
        </div>
        <div>
          <label htmlFor="legal_form" className="label">
            Rechtsvorm
          </label>
          <select id="legal_form" className="input" value={values.legal_form} onChange={(e) => set("legal_form", e.target.value)}>
            {LEGAL_FORMS.map((f) => (
              <option key={f} value={f}>
                {LEGAL_FORM_LABELS[f]}
              </option>
            ))}
          </select>
          <p className="hint">Controleer in het KvK-register. Eenmanszaak/onbekend → altijd handmatige controle.</p>
        </div>
      </div>

      <fieldset>
        <legend className="label">Openingstijden (alleen invullen als ze publiek bekend zijn)</legend>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {DAYS.map((d) => (
            <div key={d}>
              <label htmlFor={`h-${d}`} className="text-xs capitalize text-slate-500">
                {d}
              </label>
              <input
                id={`h-${d}`}
                className="input"
                placeholder="09:00–17:30"
                value={hours[d] ?? ""}
                onChange={(e) => setHours((h) => ({ ...h, [d]: e.target.value }))}
              />
            </div>
          ))}
        </div>
      </fieldset>

      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? "Opslaan…" : company ? "Wijzigingen opslaan" : "Lead toevoegen"}
        </button>
      </div>
    </form>
  );
}
