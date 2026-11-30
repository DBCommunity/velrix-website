"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { OptOut } from "@/database/types";
import { formatDateTime } from "@/lib/format";
import { api } from "./api";

const SOURCE_LABELS: Record<string, string> = {
  manual: "Handmatig",
  unsubscribe_link: "Afmeldlink",
  reply: "Reactie",
  complaint: "Klacht",
  bounce: "Bounce",
};

export function OptOutManager({ optOuts }: { optOuts: OptOut[] }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const v = value.trim();
    try {
      await api("/api/opt-outs", {
        method: "POST",
        json: v.includes("@") ? { email: v, reason } : { domain: v, reason },
      });
      setValue("");
      setReason("");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(o: OptOut) {
    if (!confirm(`${o.email ?? o.domain} van de afmeldlijst halen? Doe dit alleen bij een vergissing.`)) return;
    try {
      await api(`/api/opt-outs/${o.id}`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={add} className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor="optout" className="label">
            E-mailadres of heel domein
          </label>
          <input
            id="optout"
            className="input"
            placeholder="info@bedrijf.nl of bedrijf.nl"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            required
          />
        </div>
        <div className="flex-1">
          <label htmlFor="reason" className="label">
            Reden (optioneel)
          </label>
          <input id="reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <button className="btn-primary" disabled={busy}>
          Toevoegen
        </button>
      </form>
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      <div className="card overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Adres / domein</th>
              <th className="px-4 py-3">Bedrijf</th>
              <th className="px-4 py-3">Bron</th>
              <th className="px-4 py-3">Reden</th>
              <th className="px-4 py-3">Datum</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {optOuts.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  De afmeldlijst is leeg.
                </td>
              </tr>
            )}
            {optOuts.map((o) => (
              <tr key={o.id}>
                <td className="px-4 py-3 font-medium">{o.email ?? `*@${o.domain}`}</td>
                <td className="px-4 py-3 text-slate-600">{o.company_name ?? "—"}</td>
                <td className="px-4 py-3 text-slate-600">{SOURCE_LABELS[o.source] ?? o.source}</td>
                <td className="px-4 py-3 text-slate-600">{o.reason ?? "—"}</td>
                <td className="px-4 py-3 text-slate-500">{formatDateTime(o.created_at)}</td>
                <td className="px-4 py-3 text-right">
                  <button onClick={() => remove(o)} className="text-xs text-slate-500 hover:text-rose-600">
                    Verwijderen
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
