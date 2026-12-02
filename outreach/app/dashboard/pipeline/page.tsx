import type { Metadata } from "next";
import Link from "next/link";
import { DealActions } from "@/components/DealActions";
import { ScorePill } from "@/components/StatusBadge";
import { listPipeline, type PipelineCard } from "@/database/repositories/analytics";
import { getSettings } from "@/database/repositories/settings";
import { formatEuro } from "@/lib/format";

export const metadata: Metadata = { title: "Pipeline" };

const COLUMNS: { key: string; label: string; statuses: string[] }[] = [
  { key: "ready", label: "Website klaar", statuses: ["WEBSITE_READY", "EMAIL_READY"] },
  { key: "sent", label: "Gemaild", statuses: ["EMAIL_SENT", "OPENED"] },
  { key: "clicked", label: "Website bekeken", statuses: ["CLICKED"] },
  { key: "replied", label: "Gereageerd", statuses: ["REPLIED"] },
  { key: "interested", label: "Interesse", statuses: ["INTERESTED"] },
  { key: "sold", label: "Verkocht", statuses: ["SOLD"] },
  { key: "rejected", label: "Afgewezen", statuses: ["REJECTED"] },
];

function daysAgo(iso: string | null): string | null {
  if (!iso) return null;
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return d === 0 ? "vandaag" : d === 1 ? "gisteren" : `${d} dagen geleden`;
}

export default async function PipelinePage() {
  const [cards, settings] = await Promise.all([listPipeline(), getSettings()]);
  const maintenance =
    settings.maintenance_offer_enabled && settings.maintenance_price_cents
      ? { amountCents: settings.maintenance_price_cents, interval: settings.maintenance_interval }
      : null;
  const by = (statuses: string[]) => cards.filter((c) => statuses.includes(c.status));
  const soldTotal = by(["SOLD"]).reduce((s, c) => s + (c.sale_cents ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Pipeline</h1>
          <p className="text-sm text-slate-500">
            Kliks worden automatisch bijgehouden; reacties en verkopen leg je hier vast.
          </p>
        </div>
        <div className="card px-4 py-2 text-sm">
          Verkocht: <strong>{by(["SOLD"]).length}</strong> · {formatEuro(soldTotal)}
        </div>
      </div>
      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        <div className="flex gap-2" style={{ minWidth: `${COLUMNS.length * 10.5}rem` }}>
          {COLUMNS.map((col) => {
            const items = by(col.statuses);
            return (
              <section key={col.key} className="flex min-w-[10rem] flex-1 flex-col rounded-xl bg-slate-100/80 p-2" aria-label={col.label} data-testid={`col-${col.key}`}>
                <h2 className="flex items-center justify-between px-1.5 py-1 text-xs font-semibold uppercase tracking-wider text-slate-600">
                  {col.label} <span className="rounded-full bg-white px-2 py-0.5 tabular-nums">{items.length}</span>
                </h2>
                <div className="mt-1 space-y-2">
                  {items.length === 0 && <p className="px-1.5 py-3 text-xs text-slate-400">Leeg</p>}
                  {items.map((c: PipelineCard) => (
                    <article key={c.company_id} className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
                      <div className="flex items-start justify-between gap-2">
                        <Link href={`/dashboard/leads/${c.company_id}`} className="text-sm font-medium leading-snug hover:text-indigo-600">
                          {c.business_name}
                        </Link>
                        <ScorePill score={c.lead_score} />
                      </div>
                      <div className="text-xs text-slate-500">
                        <span className="capitalize">{[c.category, c.city].filter(Boolean).join(" · ")}</span>
                        {c.do_not_contact && (
                          <div className="mt-1 inline-block rounded-full bg-rose-100 px-2 py-0.5 font-medium text-rose-700">Afgemeld — niet mailen</div>
                        )}
                        {c.sent_at && <div>Gemaild {daysAgo(c.sent_at)}</div>}
                        {c.clicked && <div>Website bekeken ({c.click_count}×)</div>}
                        {c.status === "SOLD" && (
                          <div className="font-medium text-emerald-700">
                            {formatEuro(c.sale_cents ?? 0)}
                            {c.mrr_cents ? ` + ${formatEuro(c.mrr_cents)}/mnd` : ""}
                          </div>
                        )}
                      </div>
                      {c.preview_url && (
                        <a href={c.preview_url} target="_blank" rel="noopener noreferrer" className="block text-xs text-indigo-600 hover:underline">
                          Bekijk website
                        </a>
                      )}
                      {col.key === "ready" ? (
                        <Link href={`/dashboard/leads/${c.company_id}#email`} className="block text-xs font-medium text-slate-700 hover:underline">
                          {c.status === "EMAIL_READY" ? "Concept klaar → bekijken & versturen" : "E-mail opstellen →"}
                        </Link>
                      ) : (
                        <DealActions
                          compact
                          companyId={c.company_id}
                          outreachId={c.outreach_id}
                          status={c.status}
                          defaultPriceCents={settings.price_cents}
                          maintenanceDefault={maintenance}
                        />
                      )}
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
