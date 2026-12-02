import type { Metadata } from "next";
import { LeadFilters } from "@/components/LeadFilters";
import { LeadTable } from "@/components/LeadTable";
import { QuickFilterChips } from "@/components/QuickFilterChips";
import { StatCard } from "@/components/StatCard";
import { listCategories, listCompanies } from "@/database/repositories/companies";
import { getSettings } from "@/database/repositories/settings";
import { getDashboardStats } from "@/database/repositories/stats";
import { formatEuro, formatPercent } from "@/lib/format";

export const metadata: Metadata = { title: "Dashboard" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function DashboardPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);

  const [stats, { rows, total }, categories, settings] = await Promise.all([
    getDashboardStats(),
    listCompanies({
      status: str("status"),
      category: str("category"),
      search: str("search"),
      sort: str("sort") as "score" | "newest" | "name" | undefined,
      quick: str("filter"),
    }),
    listCategories(),
    getSettings(),
  ]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-slate-500">
            Zoekgebied: {settings.location} · {settings.search_radius_km} km · prijs{" "}
            {formatEuro(settings.price_cents, settings.currency)} · max. {settings.daily_limit} mails/dag
          </p>
        </div>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
        <StatCard label="Total leads" value={stats.total_leads} sub={`${stats.companies_found} gevonden`} />
        <StatCard label="Total websites" value={stats.total_websites} />
        <StatCard label="Websites generated" value={stats.websites_generated} />
        <StatCard label="Emails sent" value={stats.emails_sent} />
        <StatCard label="Emails opened" value={stats.emails_opened} sub={formatPercent(stats.open_rate)} />
        <StatCard label="Link clicks" value={stats.link_clicks} sub={formatPercent(stats.click_rate)} />
        <StatCard label="Replies" value={stats.replies} sub={formatPercent(stats.response_rate)} />
        <StatCard label="Sales" value={stats.sales} sub={formatPercent(stats.conversion_rate)} />
        <StatCard label="Revenue" value={formatEuro(stats.revenue_cents)} sub={stats.mrr_cents ? `+ ${formatEuro(stats.mrr_cents)}/mnd` : undefined} highlight />
      </section>

      {stats.needs_review > 0 && (
        <a
          href="/dashboard?status=NEEDS_REVIEW"
          className="block rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800 hover:bg-orange-100"
        >
          {stats.needs_review} lead(s) wachten op handmatige controle →
        </a>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">
            Leads <span className="text-sm font-normal text-slate-500">({total})</span>
          </h2>
          <LeadFilters categories={categories} />
        </div>
        <QuickFilterChips />
        <LeadTable rows={rows} />
      </section>
    </div>
  );
}
