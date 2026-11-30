import type { Company } from "@/database/types";
import { formatDateTime } from "@/lib/format";
import { LEGAL_FORM_LABELS } from "@/lib/services/compliance/contact-classifier";
import type { CheckItem, Penalty } from "@/lib/services/website-checker/website-score";
import { scoreBand } from "@/lib/services/website-checker/website-score";
import { WEBSITE_STATUS_LABELS } from "@/lib/statuses";
import { CheckWebsiteButton } from "./CheckWebsiteButton";
import { ClassificationBadge } from "./ClassificationBadge";

interface StoredCheck {
  summary?: string;
  httpStatus?: number | null;
  responseTimeMs?: number | null;
  finalUrl?: string | null;
  redirects?: string[];
  checks?: CheckItem[];
  penalties?: Penalty[];
  issues?: string[];
  emailsFound?: { email: string; source: string }[];
}

export function LeadAnalysis({ company }: { company: Company }) {
  const check = (company.website_check ?? null) as StoredCheck | null;
  const band = scoreBand(company.website_quality_score);
  const reasons = company.lead_score_reasons ?? [];

  return (
    <section className="card space-y-6 p-5" data-testid="lead-analysis">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="font-semibold">Analyse</h2>
        <CheckWebsiteButton id={company.id} hasWebsite={Boolean(company.existing_website)} />
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">Websitekwaliteit</h3>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {company.website_quality_score !== null ? `${company.website_quality_score}/100` : "—"}
          </p>
          <p className={`text-sm ${band?.color ?? "text-slate-500"}`}>
            {band?.label ?? "Nog niet gecontroleerd"} · {WEBSITE_STATUS_LABELS[company.website_status]}
          </p>
          {company.website_check_reason && <p className="mt-1 text-sm text-slate-600">{company.website_check_reason}</p>}
          <p className="mt-1 text-xs text-slate-400">
            Laatst gecontroleerd: {formatDateTime(company.last_checked_at)}
            {check?.httpStatus ? ` · HTTP ${check.httpStatus}` : ""}
            {check?.responseTimeMs ? ` · ${check.responseTimeMs} ms` : ""}
            {check?.redirects?.length ? ` · ${check.redirects.length} redirect(s)` : ""}
          </p>
          {check?.checks && check.checks.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm">
              {check.checks.map((c) => (
                <li key={c.id} className="flex items-start gap-2">
                  <span className={c.passed ? "text-emerald-600" : c.earned > 0 ? "text-amber-600" : "text-rose-600"} aria-hidden>
                    {c.passed ? "✓" : c.earned > 0 ? "◐" : "✗"}
                  </span>
                  <span className="flex-1">
                    {c.label}
                    {c.detail && <span className="block text-xs text-slate-500">{c.detail}</span>}
                  </span>
                  <span className="text-xs tabular-nums text-slate-500">
                    {c.earned}/{c.points}
                  </span>
                </li>
              ))}
              {check.penalties?.map((p) => (
                <li key={p.id} className="flex items-start gap-2 text-rose-700">
                  <span aria-hidden>−</span>
                  <span className="flex-1">{p.label}</span>
                  <span className="text-xs tabular-nums">{p.points}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-6">
          <div>
            <h3 className="text-sm font-semibold">Lead score</h3>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{company.lead_score ?? "—"}</p>
            <ul className="mt-2 space-y-1 text-sm">
              {reasons.map((r, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>{r.reason}</span>
                  <span className={`tabular-nums ${r.points > 0 ? "text-emerald-700" : r.points < 0 ? "text-rose-700" : "text-slate-400"}`}>
                    {r.points > 0 ? `+${r.points}` : r.points}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold">Compliance</h3>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <ClassificationBadge value={company.contact_classification} />
              <span className="text-xs text-slate-500">Rechtsvorm: {LEGAL_FORM_LABELS[company.legal_form]}</span>
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {company.contact_classification_reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
            {check?.emailsFound && check.emailsFound.length > 1 && (
              <p className="mt-2 text-xs text-slate-500">
                Gevonden adressen op de website: {check.emailsFound.map((e) => e.email).join(", ")}
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
