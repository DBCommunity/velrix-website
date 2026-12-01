import type { Metadata } from "next";
import Link from "next/link";
import { ClassificationBadge } from "@/components/ClassificationBadge";
import { ScorePill } from "@/components/StatusBadge";
import { countSentToday, listOutreachQueue } from "@/database/repositories/outreach";
import { getSettings } from "@/database/repositories/settings";
import { formatDateTime } from "@/lib/format";
import type { ContactClassification } from "@/lib/services/compliance/contact-classifier";
import { isDemoMode } from "@/lib/services/demo";
import { missingSenderFields } from "@/lib/services/email/outreach.service";

export const metadata: Metadata = { title: "E-mail" };

const STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: "Concept", cls: "bg-amber-50 text-amber-800" },
  approved: { label: "Opnieuw proberen", cls: "bg-orange-50 text-orange-800" },
  sending: { label: "Versturen…", cls: "bg-sky-50 text-sky-700" },
  sent: { label: "Verstuurd", cls: "bg-emerald-50 text-emerald-700" },
  failed: { label: "Mislukt", cls: "bg-rose-50 text-rose-700" },
  bounced: { label: "Gebounced", cls: "bg-rose-50 text-rose-700" },
};

export default async function OutreachPage() {
  const [rows, sentToday, settings] = await Promise.all([listOutreachQueue(), countSentToday(), getSettings()]);
  const missing = missingSenderFields(settings);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">E-mail</h1>
          <p className="text-sm text-slate-500">
            Elke mail wordt pas verstuurd nadat jij hem bekijkt en op &quot;Approve &amp; Send&quot; klikt.
          </p>
        </div>
        <div className="card px-4 py-2 text-sm" data-testid="daily-counter">
          Vandaag verstuurd: <strong className="tabular-nums">{sentToday}</strong> / {settings.daily_limit}
        </div>
      </div>
      {isDemoMode() && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          DEMO_MODE staat aan: e-mails worden NIET echt verstuurd.
        </p>
      )}
      {missing.length > 0 && (
        <p className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-800">
          Vul eerst je afzendergegevens in onder{" "}
          <Link href="/dashboard/settings" className="font-medium underline">Instellingen</Link>: {missing.join(", ")}. Zonder
          deze gegevens wordt er niets verstuurd.
        </p>
      )}
      <div className="card overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-3 py-2.5">Bedrijf</th>
              <th className="px-3 py-2.5">Aan</th>
              <th className="px-3 py-2.5">Onderwerp</th>
              <th className="px-3 py-2.5">Score</th>
              <th className="px-3 py-2.5">Compliance</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Verstuurd</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  Nog geen e-mails. Open een lead met een gepubliceerde website en klik op &quot;E-mail opstellen&quot;.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.outreach_id} className="hover:bg-slate-50/70">
                <td className="px-3 py-2.5">
                  <Link href={`/dashboard/leads/${r.company_id}#email`} className="font-medium text-slate-900 hover:text-indigo-600">
                    {r.business_name}
                  </Link>
                </td>
                <td className="max-w-[180px] truncate px-3 py-2.5 text-xs">{r.email}</td>
                <td className="max-w-[280px] truncate px-3 py-2.5 text-xs text-slate-600" title={r.subject}>{r.subject}</td>
                <td className="px-3 py-2.5"><ScorePill score={r.lead_score} /></td>
                <td className="px-3 py-2.5"><ClassificationBadge value={r.contact_classification as ContactClassification} /></td>
                <td className="px-3 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[r.status]?.cls ?? ""}`} title={r.error ?? undefined}>
                    {STATUS[r.status]?.label ?? r.status}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-xs text-slate-500">{formatDateTime(r.sent_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
