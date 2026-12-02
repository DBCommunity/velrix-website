"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "./api";

/** Knoppen om een reactie of verkoop vast te leggen (pipeline + lead-pagina). */
export function DealActions({
  companyId,
  outreachId,
  status,
  defaultPriceCents,
  maintenanceDefault,
  compact = false,
}: {
  companyId: string;
  outreachId: string | null;
  status: string;
  defaultPriceCents: number;
  maintenanceDefault: { amountCents: number; interval: "month" | "year" } | null;
  compact?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saleOpen, setSaleOpen] = useState(false);
  const [price, setPrice] = useState(String(defaultPriceCents / 100));
  const [withMaintenance, setWithMaintenance] = useState(false);
  const [maintPrice, setMaintPrice] = useState(maintenanceDefault ? String(maintenanceDefault.amountCents / 100) : "");
  const [maintInterval, setMaintInterval] = useState<"month" | "year">(maintenanceDefault?.interval ?? "month");
  const [notes, setNotes] = useState("");

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const reply = (outcome: "replied" | "interested" | "not_interested") => {
    const note = prompt(
      outcome === "not_interested" ? "Korte notitie (optioneel), bijv. 'heeft al een webbouwer'" : "Korte notitie over de reactie (optioneel)",
    );
    if (note === null) return;
    const optOut = outcome === "not_interested" && confirm("Wil dit bedrijf ook geen e-mail meer ontvangen? (op de afmeldlijst zetten)");
    run(() => api(`/api/outreach/${outreachId}/reply`, { method: "POST", json: { outcome, note: note || null, optOut } }));
  };

  const sent = ["EMAIL_SENT", "OPENED", "CLICKED"].includes(status);
  const btn = compact ? "rounded-md border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-50" : "btn-secondary";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {outreachId && sent && (
          <button className={btn} disabled={busy} onClick={() => reply("replied")}>
            Reactie ontvangen
          </button>
        )}
        {outreachId && (sent || status === "REPLIED") && (
          <button className={btn} disabled={busy} onClick={() => reply("interested")}>
            Interesse
          </button>
        )}
        {outreachId && (sent || status === "REPLIED" || status === "INTERESTED") && (
          <button className={btn} disabled={busy} onClick={() => reply("not_interested")}>
            Geen interesse
          </button>
        )}
        {status !== "SOLD" && status !== "REJECTED" && (sent || ["REPLIED", "INTERESTED"].includes(status)) && (
          <button className={compact ? `${btn} border-emerald-300 text-emerald-800` : "btn-primary"} disabled={busy} onClick={() => setSaleOpen((o) => !o)}>
            Verkocht…
          </button>
        )}
      </div>

      {saleOpen && (
        <form
          className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            const cents = Math.round(Number(price.replace(",", ".")) * 100);
            const m = withMaintenance ? Math.round(Number(maintPrice.replace(",", ".")) * 100) : 0;
            run(async () => {
              await api(`/api/companies/${companyId}/sale`, {
                method: "POST",
                json: { amount_cents: cents, maintenance: withMaintenance && m > 0 ? { amount_cents: m, interval: maintInterval } : null, notes: notes || null },
              });
              setSaleOpen(false);
            });
          }}
        >
          <label className="block">
            <span className="text-xs text-slate-600">Verkoopprijs website (€, eenmalig)</span>
            <input className="input mt-1" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} required />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={withMaintenance} onChange={(e) => setWithMaintenance(e.target.checked)} />
            <span>Ook onderhoud/hosting afgesloten</span>
          </label>
          {withMaintenance && (
            <div className="flex gap-2">
              <input className="input" inputMode="decimal" placeholder="Bedrag (€)" value={maintPrice} onChange={(e) => setMaintPrice(e.target.value)} aria-label="Bedrag onderhoud" required />
              <select className="input w-auto" value={maintInterval} onChange={(e) => setMaintInterval(e.target.value as "month" | "year")} aria-label="Periode">
                <option value="month">per maand</option>
                <option value="year">per jaar</option>
              </select>
            </div>
          )}
          <input className="input" placeholder="Notitie (optioneel)" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Notitie verkoop" />
          <button className="btn-primary w-full" disabled={busy}>
            {busy ? "Opslaan…" : "Verkoop registreren"}
          </button>
        </form>
      )}
      {error && <p className="text-xs text-rose-700">{error}</p>}
    </div>
  );
}
