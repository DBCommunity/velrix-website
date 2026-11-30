import type { Metadata } from "next";
import { DiscoveryPanel } from "@/components/DiscoveryPanel";
import { DiscoveryResultsTable } from "@/components/DiscoveryResultsTable";
import { QuickFilterChips } from "@/components/QuickFilterChips";
import { listCompanies } from "@/database/repositories/companies";
import { getRunProgress } from "@/database/repositories/discovery";
import { getSettings } from "@/database/repositories/settings";
import { isDemoMode } from "@/lib/services/demo";

export const metadata: Metadata = { title: "Lead finder" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function DiscoverPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const runParam = str("run");
  const settings = await getSettings();
  const latest = await getRunProgress(runParam ?? null);
  const scope = str("scope") === "all" ? "all" : "run";
  const { rows, total } = await listCompanies({
    runId: scope === "run" ? latest?.id : undefined,
    quick: str("filter"),
    includeSkipped: true,
    limit: 500,
  });
  const showRows = scope === "all" || latest ? rows : [];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Lead finder</h1>
        <p className="text-sm text-slate-500">
          Zoek lokale bedrijven, controleer hun website en bereken de lead score. Er worden in deze fase géén websites
          gemaakt en géén e-mails verstuurd.
        </p>
      </div>

      <DiscoveryPanel
        defaults={{
          location: settings.location,
          radius_km: settings.search_radius_km,
          max_results: settings.max_leads_per_search,
          max_limit: settings.max_leads_per_search,
        }}
        categories={settings.categories}
        initialRun={latest}
        demo={isDemoMode()}
      />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">
            Resultaten{" "}
            <span className="text-sm font-normal text-slate-500">
              ({scope === "run" && latest ? `zoekactie van ${new Date(latest.started_at).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam" })}` : "alle leads"} · {total})
            </span>
          </h2>
          <div className="flex gap-2 text-sm">
            <a href={`?${new URLSearchParams({ ...(latest ? { run: latest.id } : {}), ...(str("filter") ? { filter: str("filter")! } : {}) })}`} className={scope === "run" ? "font-medium text-indigo-700" : "text-slate-500 hover:text-slate-900"}>
              Deze zoekactie
            </a>
            <span className="text-slate-300">|</span>
            <a href={`?${new URLSearchParams({ scope: "all", ...(str("filter") ? { filter: str("filter")! } : {}) })}`} className={scope === "all" ? "font-medium text-indigo-700" : "text-slate-500 hover:text-slate-900"}>
              Alle leads
            </a>
          </div>
        </div>
        <QuickFilterChips />
        <DiscoveryResultsTable rows={showRows} />
      </section>
    </div>
  );
}
