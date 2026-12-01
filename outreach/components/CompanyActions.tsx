"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Company } from "@/database/types";
import {
  COMPANY_STATUSES,
  STATUS_LABELS,
  SYSTEM_ONLY_STATUSES,
  type CompanyStatus,
} from "@/lib/statuses";
import { api } from "./api";

export function CompanyActions({ company }: { company: Company }) {
  const router = useRouter();
  const [status, setStatus] = useState<CompanyStatus>(company.status);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const canApprove = !company.approved_at && !company.do_not_contact && company.website_status !== "professional";

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-semibold">Workflow</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            className="btn-primary"
            disabled={!canApprove || busy !== null}
            onClick={() =>
              run("approve", async () => {
                await api(`/api/companies/${company.id}/approve`, { method: "POST" });
                // Direct daarna de website laten maken (de workflow: Approve → AI maakt website).
                await api("/api/websites/generate", { method: "POST", json: { companyId: company.id } });
              })
            }
            title={
              company.approved_at
                ? "Al goedgekeurd"
                : company.do_not_contact
                  ? "Staat op afmeldlijst"
                  : "Goedkeuren voor websitegeneratie"
            }
          >
            {company.approved_at ? "✓ Goedgekeurd" : busy === "approve" ? "Website wordt gemaakt…" : "Approve & maak website"}
          </button>
          <button className="btn-secondary" disabled title="Beschikbaar vanaf Fase 4 (e-mail)">
            Approve &amp; Send
          </button>
        </div>
        <p className="hint">
          Approve = lead goedkeuren; daarna maakt de AI direct een website die automatisch getest wordt. &quot;Approve
          &amp; Send&quot; (e-mail) wordt actief in Fase 4.
        </p>
      </div>

      <div>
        <h3 className="text-sm font-semibold">Status handmatig wijzigen</h3>
        <div className="mt-2 flex flex-col gap-2">
          <select
            className="input"
            value={status}
            onChange={(e) => setStatus(e.target.value as CompanyStatus)}
            aria-label="Nieuwe status"
          >
            {COMPANY_STATUSES.map((s) => (
              <option key={s} value={s} disabled={SYSTEM_ONLY_STATUSES.has(s) && s !== company.status}>
                {STATUS_LABELS[s]}
                {SYSTEM_ONLY_STATUSES.has(s) ? " (automatisch)" : ""}
              </option>
            ))}
          </select>
          <input
            className="input"
            placeholder="Reden (optioneel)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <button
            className="btn-secondary"
            disabled={status === company.status || busy !== null}
            onClick={() =>
              run("status", async () => {
                await api(`/api/companies/${company.id}/status`, {
                  method: "POST",
                  json: { status, reason },
                });
                setReason("");
              })
            }
          >
            {busy === "status" ? "Bezig…" : "Status opslaan"}
          </button>
          {status === "SOLD" && company.status !== "SOLD" && (
            <p className="hint">Bij &quot;Verkocht&quot; wordt automatisch een verkoop tegen de huidige prijs geregistreerd.</p>
          )}
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold">Contact</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {company.do_not_contact ? (
            <button
              className="btn-secondary"
              disabled={busy !== null}
              onClick={() =>
                confirm("Weet je zeker dat dit bedrijf weer benaderd mag worden?") &&
                run("allow", () => api(`/api/companies/${company.id}/contact`, { method: "POST", json: { action: "allow" } }))
              }
            >
              Markering &apos;niet benaderen&apos; opheffen
            </button>
          ) : (
            <button
              className="btn-danger"
              disabled={busy !== null || !company.email}
              title={company.email ? "" : "Geen e-mailadres bekend"}
              onClick={() =>
                confirm(`${company.email} op de afmeldlijst zetten? Dit bedrijf wordt daarna nooit meer gemaild.`) &&
                run("optout", () => api(`/api/companies/${company.id}/contact`, { method: "POST", json: { action: "opt_out" } }))
              }
            >
              Afmelden (opt-out)
            </button>
          )}
          <button
            className="btn-danger"
            disabled={busy !== null}
            onClick={() =>
              confirm(`"${company.business_name}" definitief verwijderen inclusief websites en mails?`) &&
              run("delete", async () => {
                await api(`/api/companies/${company.id}`, { method: "DELETE" });
                router.push("/dashboard");
              })
            }
          >
            Verwijderen
          </button>
        </div>
      </div>

      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
    </div>
  );
}
