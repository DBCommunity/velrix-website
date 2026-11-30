import Link from "next/link";
import type { CompanyListRow } from "@/database/types";
import { hostOf } from "@/lib/format";
import { scoreBand } from "@/lib/services/website-checker/website-score";
import { WEBSITE_STATUS_LABELS } from "@/lib/statuses";
import { ClassificationBadge } from "./ClassificationBadge";
import { ScorePill, StatusBadge } from "./StatusBadge";

export function DiscoveryResultsTable({ rows }: { rows: CompanyListRow[] }) {
  if (!rows.length) {
    return <div className="card p-10 text-center text-sm text-slate-500">Geen resultaten met deze filters.</div>;
  }
  return (
    <div className="card overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-200 text-sm" data-testid="discovery-results">
        <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-3 py-2.5">Bedrijf</th>
            <th className="px-3 py-2.5">Categorie</th>
            <th className="px-3 py-2.5">Plaats</th>
            <th className="px-3 py-2.5">Website</th>
            <th className="px-3 py-2.5">Website score</th>
            <th className="px-3 py-2.5">Lead score</th>
            <th className="px-3 py-2.5">Reviews</th>
            <th className="px-3 py-2.5">E-mail</th>
            <th className="px-3 py-2.5">Compliance</th>
            <th className="px-3 py-2.5">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((c) => {
            const band = scoreBand(c.website_quality_score);
            return (
              <tr key={c.id} className="hover:bg-slate-50/70">
                <td className="px-3 py-2.5">
                  <Link href={`/dashboard/leads/${c.id}`} className="block min-w-[140px] font-medium text-slate-900 hover:text-indigo-600">
                    {c.business_name}
                  </Link>
                </td>
                <td className="px-3 py-2.5 capitalize text-slate-600">{c.category ?? "—"}</td>
                <td className="px-3 py-2.5 text-slate-600">{c.city ?? "—"}</td>
                <td className="px-3 py-2.5">
                  <div className="whitespace-nowrap text-xs text-slate-700">{WEBSITE_STATUS_LABELS[c.website_status]}</div>
                  {c.existing_website && (
                    <a href={c.existing_website} target="_blank" rel="noopener noreferrer nofollow" className="block max-w-[160px] truncate text-xs text-slate-500 hover:underline">
                      {hostOf(c.existing_website)}
                    </a>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  {c.website_quality_score !== null ? (
                    <span className={`text-xs font-medium tabular-nums ${band?.color ?? ""}`} title={band?.label}>
                      {c.website_quality_score}/100
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <ScorePill score={c.lead_score} />
                </td>
                <td className="px-3 py-2.5 text-xs tabular-nums text-slate-600">
                  {c.review_count !== null ? `${c.review_count}${c.rating ? ` · ${c.rating}★` : ""}` : "—"}
                </td>
                <td className="max-w-[170px] truncate px-3 py-2.5 text-xs" title={c.email ?? undefined}>
                  {c.email ?? <span className="text-slate-400">geen</span>}
                </td>
                <td className="px-3 py-2.5">
                  <ClassificationBadge value={c.contact_classification} title={c.contact_classification_reasons?.join(" ")} />
                </td>
                <td className="px-3 py-2.5">
                  <StatusBadge status={c.status} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
