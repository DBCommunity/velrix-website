import type { FunnelStage } from "@/database/repositories/analytics";

/**
 * Funnel als horizontale staafgrafiek: één reeks, één kleur (blauw), dunne staven
 * vanaf één basislijn, waarde aan de tip in teksteinkt, stap-conversie ernaast.
 * Hover/focus toont een tooltip; de tabel eronder is de toegankelijke weergave.
 */
const BAR = "#257de0";

function pct(a: number, b: number): string {
  if (!b) return "—";
  const v = (a / b) * 100;
  return `${v < 10 && v > 0 ? v.toFixed(1) : Math.round(v)}%`;
}

export function FunnelChart({ stages }: { stages: FunnelStage[] }) {
  const max = Math.max(1, ...stages.map((s) => s.count));
  return (
    <figure className="space-y-2" aria-label="Funnel van gevonden bedrijven tot verkoop">
      <ol className="space-y-2.5">
        {stages.map((s, i) => {
          const prev = i > 0 ? stages[i - 1].count : null;
          const width = s.count === 0 ? 0 : Math.max(1.5, (s.count / max) * 100);
          const tip = `${s.label}: ${s.count}${prev !== null ? ` (${pct(s.count, prev)} van vorige stap)` : ""}`;
          return (
            <li key={s.key} className="grid grid-cols-[minmax(0,9.5rem)_1fr_3.5rem] items-center gap-3 text-sm sm:grid-cols-[12rem_1fr_4.5rem]">
              <span className="truncate text-slate-600">{s.label}</span>
              <div className="group relative flex h-6 items-center" tabIndex={0} aria-label={tip}>
                <div
                  className="h-5 rounded-r-[4px] transition-[filter] group-hover:brightness-110 group-focus:brightness-110"
                  style={{ width: `${width}%`, background: BAR }}
                />
                <span className="ml-2 text-xs font-semibold tabular-nums text-slate-900">{s.count}</span>
                <span
                  role="tooltip"
                  className="pointer-events-none absolute -top-8 left-0 z-10 hidden whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white shadow group-hover:block group-focus:block"
                >
                  {tip}
                </span>
              </div>
              <span className="text-right text-xs tabular-nums text-slate-500">{prev !== null ? pct(s.count, prev) : ""}</span>
            </li>
          );
        })}
      </ol>
      <figcaption className="text-xs text-slate-500">Rechts: percentage ten opzichte van de vorige stap.</figcaption>
    </figure>
  );
}
