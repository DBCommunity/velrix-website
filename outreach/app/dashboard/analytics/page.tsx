import type { Metadata } from "next";
import { FunnelChart } from "@/components/FunnelChart";
import { StatCard } from "@/components/StatCard";
import { getAnalytics } from "@/database/repositories/analytics";
import { formatEuro, formatPercent } from "@/lib/format";

export const metadata: Metadata = { title: "Analytics" };

const usd = (v: number) => `$${v.toFixed(2)}`;

export default async function AnalyticsPage() {
  const a = await getAnalytics();
  const totalCostEur = (a.costs.placesUsd + a.costs.aiUsd) * 0.92; // grove omrekening USD→EUR, alleen indicatief
  const net = a.revenue.oneOffCents / 100 - totalCostEur;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Analytics</h1>
        <p className="text-sm text-slate-500">Van gevonden bedrijf tot verkoop. Alle cijfers komen rechtstreeks uit de database.</p>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label="Kerncijfers">
        <StatCard label="Omzet (eenmalig)" value={formatEuro(a.revenue.oneOffCents)} sub={`${a.revenue.websiteSales} verkochte websites${a.revenue.salesOutsideEmail ? ` (${a.revenue.salesOutsideEmail} buiten de mailflow)` : ""}`} highlight />
        <StatCard label="Terugkerend (MRR)" value={formatEuro(a.revenue.mrrCents)} sub={`${a.revenue.maintenanceContracts} onderhoudscontract(en)`} />
        <StatCard label="Conversie" value={formatPercent(a.rates.conversion)} sub="verkocht na mail / verstuurd" />
        <StatCard label="Response rate" value={formatPercent(a.rates.response)} sub="gereageerd / verstuurd" />
        <StatCard label="Click rate" value={formatPercent(a.rates.click)} sub="geklikt / verstuurd" />
        <StatCard label="Open rate" value={a.trackOpens ? formatPercent(a.rates.open) : "uit"} sub={a.trackOpens ? "geopend / verstuurd" : "open-tracking staat uit"} />
      </section>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="card p-5 lg:col-span-3">
          <h2 className="font-semibold">Funnel</h2>
          <div className="mt-4">
            <FunnelChart stages={a.funnel} />
          </div>
        </section>

        <section className="card p-5 lg:col-span-2">
          <h2 className="font-semibold">Omzetprognose</h2>
          <p className="mt-1 text-sm text-slate-500">Omzet = aantal verkochte websites × {formatEuro(a.priceCents)}</p>
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-1.5">Verkopen</th>
                <th className="py-1.5 text-right">Omzet</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[a.revenue.websiteSales, 10, 25, 50, 100].map((nSales, i) => (
                <tr key={i} className={i === 0 ? "font-medium" : ""}>
                  <td className="py-1.5">{i === 0 ? `Nu: ${nSales}` : nSales}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatEuro(nSales * a.priceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {a.revenue.avgSaleCents !== null && a.revenue.avgSaleCents !== a.priceCents && (
            <p className="mt-2 text-xs text-slate-500">Gemiddelde werkelijke verkoopprijs: {formatEuro(a.revenue.avgSaleCents)}</p>
          )}
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="font-semibold">E-mailgezondheid</h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            {[
              ["Verstuurd", a.emailHealth.sent],
              ["Afgeleverd (Resend)", a.emailHealth.delivered],
              ["Gebounced", a.emailHealth.bounced],
              ["Spamklachten", a.emailHealth.complained],
              ["Afgemeld via link", a.emailHealth.unsubscribed],
              ["Scanner-kliks gefilterd", a.emailHealth.botClicksFiltered],
            ].map(([label, value]) => (
              <div key={label as string} className="flex justify-between border-b border-slate-100 py-1">
                <dt className="text-slate-600">{label}</dt>
                <dd className="tabular-nums font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {a.emailHealth.sent > 0 && (a.emailHealth.bounced / a.emailHealth.sent > 0.03 || a.emailHealth.complained > 0) && (
            <p className="mt-3 rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-800">
              Let op: bounce- of klachtpercentage is hoog. Verlaag de daglimiet en controleer je leads voordat je verder mailt.
            </p>
          )}
        </section>

        <section className="card p-5">
          <h2 className="font-semibold">Kosten en rendement (indicatief)</h2>
          <dl className="mt-3 space-y-1.5 text-sm">
            <div className="flex justify-between"><dt className="text-slate-600">Google Places ({a.costs.placesRequests} requests)</dt><dd className="tabular-nums">{usd(a.costs.placesUsd)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-600">Claude ({a.costs.generations} generaties, {(a.costs.aiInputTokens + a.costs.aiOutputTokens).toLocaleString("nl-NL")} tokens)</dt><dd className="tabular-nums">{usd(a.costs.aiUsd)}</dd></div>
            <div className="flex justify-between border-t border-slate-100 pt-1.5"><dt className="text-slate-600">Omzet − API-kosten</dt><dd className="tabular-nums font-semibold">{formatEuro(Math.round(net * 100))}</dd></div>
          </dl>
          <p className="mt-2 text-xs text-slate-500">
            Schatting: vóór gratis tegoeden, exclusief Resend/hosting; USD omgerekend tegen ±0,92. Gratis tegoeden maken de werkelijke kosten vaak lager.
          </p>
        </section>
      </div>

      <section className="card overflow-x-auto p-5">
        <h2 className="font-semibold">Per branche</h2>
        <table className="mt-3 min-w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="py-2 pr-4">Branche</th>
              <th className="py-2 pr-4 text-right">Leads</th>
              <th className="py-2 pr-4 text-right">Verstuurd</th>
              <th className="py-2 pr-4 text-right">Geklikt</th>
              <th className="py-2 pr-4 text-right">Gereageerd</th>
              <th className="py-2 pr-4 text-right">Verkocht</th>
              <th className="py-2 pr-4 text-right">Conversie</th>
              <th className="py-2 text-right">Omzet</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {a.byCategory.map((r) => (
              <tr key={r.category}>
                <td className="py-2 pr-4 capitalize">{r.category}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{r.leads}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{r.sent}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{r.clicked}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{r.replied}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{r.sold}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{formatPercent(r.sent ? r.sold / r.sent : null)}</td>
                <td className="py-2 text-right tabular-nums">{formatEuro(r.revenue_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card overflow-x-auto p-5">
        <h2 className="font-semibold">Per week (laatste 12 weken)</h2>
        <table className="mt-3 min-w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="py-2 pr-4">Week van</th>
              <th className="py-2 pr-4 text-right">Verstuurd</th>
              <th className="py-2 pr-4 text-right">Geklikt</th>
              <th className="py-2 pr-4 text-right">Gereageerd</th>
              <th className="py-2 pr-4 text-right">Verkocht</th>
              <th className="py-2 text-right">Omzet</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {a.weekly.map((w) => (
              <tr key={w.week}>
                <td className="py-2 pr-4 tabular-nums">{new Date(w.week).toLocaleDateString("nl-NL", { day: "numeric", month: "short" })}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{w.sent}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{w.clicked}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{w.replied}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{w.sold}</td>
                <td className="py-2 text-right tabular-nums">{formatEuro(w.revenue_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
