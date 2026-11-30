import Link from "next/link";
import type { CompanyListRow } from "@/database/types";
import { hostOf } from "@/lib/format";
import { WEBSITE_STATUS_LABELS } from "@/lib/statuses";
import { ClassificationBadge } from "./ClassificationBadge";
import { ScorePill, StatusBadge } from "./StatusBadge";

export function LeadTable({ rows }: { rows: CompanyListRow[] }) {
  if (!rows.length) {
    return (
      <div className="card p-10 text-center text-sm text-slate-500">
        Nog geen leads gevonden met deze filters.{" "}
        <Link href="/dashboard/leads/new" className="font-medium text-indigo-600 hover:underline">
          Voeg handmatig een lead toe
        </Link>{" "}
        of gebruik de{" "}
        <Link href="/dashboard/leads/discover" className="font-medium text-indigo-600 hover:underline">
          lead finder
        </Link>
        .
      </div>
    );
  }
  return (
    <div className="card overflow-x-auto">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-4 py-3">Bedrijf</th>
            <th className="px-4 py-3">Categorie</th>
            <th className="px-4 py-3">Website</th>
            <th className="px-4 py-3">Score</th>
            <th className="px-4 py-3">Preview</th>
            <th className="px-4 py-3">E-mail</th>
            <th className="px-4 py-3">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((c) => (
            <tr key={c.id} className="hover:bg-slate-50/70">
              <td className="px-4 py-3">
                <Link href={`/dashboard/leads/${c.id}`} className="font-medium text-slate-900 hover:text-indigo-600">
                  {c.business_name}
                </Link>
                <div className="text-xs text-slate-500">{c.city ?? "—"}</div>
              </td>
              <td className="px-4 py-3 capitalize text-slate-600">{c.category ?? "—"}</td>
              <td className="px-4 py-3">
                <div className="text-xs text-slate-700">{WEBSITE_STATUS_LABELS[c.website_status]}</div>
                {c.existing_website && (
                  <a
                    href={c.existing_website}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="text-xs text-slate-500 hover:underline"
                  >
                    {hostOf(c.existing_website)}
                  </a>
                )}
              </td>
              <td className="px-4 py-3">
                <ScorePill score={c.lead_score} />
                {c.website_quality_score !== null && (
                  <div className="mt-1 text-[11px] text-slate-500">site {c.website_quality_score}/100</div>
                )}
              </td>
              <td className="px-4 py-3">
                {c.preview_url ? (
                  <a href={c.preview_url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-indigo-600 hover:underline">
                    Bekijk
                  </a>
                ) : (
                  <span className="text-xs text-slate-400">—</span>
                )}
              </td>
              <td className="px-4 py-3 text-xs">
                {c.do_not_contact ? (
                  <span className="font-medium text-rose-600">Afgemeld</span>
                ) : c.email ? (
                  <span className="text-slate-700">{c.email}</span>
                ) : (
                  <span className="text-slate-400">geen</span>
                )}
                {c.outreach_status && <div className="text-slate-500">mail: {c.outreach_status}</div>}
                <div className="mt-1">
                  <ClassificationBadge value={c.contact_classification} title={c.contact_classification_reasons?.join(" ")} />
                </div>
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={c.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
