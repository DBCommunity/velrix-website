"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "./api";

export interface WebsitePanelData {
  id: string;
  status: string;
  preview_url: string | null;
  template: string | null;
  revision_count: number;
  repair_attempts: number;
  model: string | null;
  input_tokens: number;
  output_tokens: number;
  generation_ms: number | null;
  error: string | null;
  qa_passed: boolean | null;
  published_at: string | null;
  qa_report: {
    passed: boolean;
    websiteScore: number | null;
    checks: { id: string; label: string; passed: boolean; severity: "error" | "warning"; detail?: string }[];
    browser: { ran: boolean; reason?: string } | null;
  } | null;
}

const STATUS_TEXT: Record<string, string> = {
  generating: "Wordt gemaakt…",
  published: "Gepubliceerd",
  needs_review: "Handmatige controle nodig",
  failed: "Mislukt",
  draft: "Concept",
};

export function WebsitePanel({
  companyId,
  website,
  canGenerate,
  blockedReason,
}: {
  companyId: string;
  website: WebsitePanelData | null;
  canGenerate: boolean;
  blockedReason: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [view, setView] = useState<"desktop" | "mobile">("desktop");
  const [showQa, setShowQa] = useState(false);

  async function generate() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api<{ published: boolean; attempts: number }>("/api/websites/generate", {
        method: "POST",
        json: { companyId },
      });
      setMessage(
        res.published
          ? `Website gepubliceerd${res.attempts > 1 ? ` na ${res.attempts - 1} reparatiepoging(en)` : ""}.`
          : "De website haalde de kwaliteitscontrole niet en is NIET gepubliceerd. Bekijk het QA-rapport.",
      );
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const qa = website?.qa_report;
  const failed = qa?.checks.filter((c) => !c.passed) ?? [];

  return (
    <section className="card space-y-4 p-5" data-testid="website-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Website</h2>
          {website ? (
            <p className="text-sm text-slate-600">
              <span className={website.status === "published" ? "font-medium text-emerald-700" : website.status === "needs_review" ? "font-medium text-orange-700" : ""}>
                {STATUS_TEXT[website.status] ?? website.status}
              </span>
              {website.template && <> · {website.template}</>} · {website.revision_count} revisie(s) · {website.repair_attempts} reparatie(s)
              {qa?.websiteScore != null && <> · kwaliteit {qa.websiteScore}/100</>}
            </p>
          ) : (
            <p className="text-sm text-slate-500">Nog geen website gegenereerd.</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={generate} disabled={!canGenerate || busy} title={blockedReason ?? ""}>
            {busy ? "Bezig… (±1-2 min)" : website ? "Opnieuw genereren" : "Website genereren"}
          </button>
          {website?.qa_passed && (
            <a className="btn-secondary" href={`/api/websites/${website.id}/export`}>
              Download HTML
            </a>
          )}
        </div>
      </div>

      {!canGenerate && blockedReason && <p className="text-sm text-slate-500">{blockedReason}</p>}
      {busy && (
        <p className="rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-800" aria-live="polite">
          De AI schrijft de teksten; daarna volgen automatische tests (feiten, claims, links, SEO, mobiel). Bij fouten
          wordt tot 3 keer automatisch gerepareerd.
        </p>
      )}
      {message && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</p>}
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {website?.error && <p className="rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-800">{website.error}</p>}

      {website?.preview_url && website.status === "published" && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <a href={website.preview_url} target="_blank" rel="noopener noreferrer" className="break-all text-sm font-medium text-indigo-600 hover:underline" data-testid="preview-link">
              {website.preview_url}
            </a>
            <div className="flex gap-1" role="group" aria-label="Weergave">
              {(["desktop", "mobile"] as const).map((v) => (
                <button key={v} onClick={() => setView(v)} aria-pressed={view === v} className={`rounded-md px-2.5 py-1 text-xs ${view === v ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"}`}>
                  {v === "desktop" ? "Desktop" : "Mobiel"}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
            <iframe
              title="Preview van de website"
              src={`/demo/${website.preview_url.split("/").pop()}`}
              className="mx-auto block bg-white"
              style={{ width: view === "mobile" ? 390 : "100%", height: 560, maxWidth: "100%" }}
              sandbox=""
              loading="lazy"
            />
          </div>
        </div>
      )}

      {qa && (
        <div>
          <button className="text-sm font-medium text-slate-700 hover:text-slate-900" onClick={() => setShowQa((s) => !s)} aria-expanded={showQa}>
            {showQa ? "▾" : "▸"} QA-rapport: {qa.passed ? "geslaagd" : "afgekeurd"} ({qa.checks.length - failed.length}/{qa.checks.length} checks
            {failed.length ? `, ${failed.length} niet geslaagd` : ""})
          </button>
          {showQa && (
            <ul className="mt-2 space-y-1 text-sm" data-testid="qa-report">
              {qa.checks.map((c) => (
                <li key={c.id} className="flex items-start gap-2">
                  <span aria-hidden className={c.passed ? "text-emerald-600" : c.severity === "error" ? "text-rose-600" : "text-amber-600"}>
                    {c.passed ? "✓" : c.severity === "error" ? "✗" : "!"}
                  </span>
                  <span>
                    {c.label}
                    {c.detail && !c.passed && <span className="block text-xs text-slate-500">{c.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {website?.model && (
        <p className="text-xs text-slate-400">
          Generator: {website.model} · {website.input_tokens + website.output_tokens} tokens
          {website.generation_ms ? ` · ${Math.round(website.generation_ms / 1000)} s` : ""}
        </p>
      )}
    </section>
  );
}
