"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RunProgress } from "@/database/repositories/discovery";
import type { SearchPlan } from "@/lib/services/lead-finder/cost";
import { api } from "./api";

interface Props {
  defaults: { location: string; radius_km: number; max_results: number; max_limit: number };
  categories: string[];
  initialRun: RunProgress | null;
  demo: boolean;
}

interface Estimate {
  plan: SearchPlan;
  demo: boolean;
  maxWebsiteChecks: number;
}

function Counter({ label, value, tone = "" }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`text-xl font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  );
}

export function DiscoveryPanel({ defaults, categories, initialRun, demo }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [location, setLocation] = useState(defaults.location);
  const [radius, setRadius] = useState(String(defaults.radius_km));
  const [category, setCategory] = useState("");
  const [maxResults, setMaxResults] = useState(String(defaults.max_results));
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [run, setRun] = useState<RunProgress | null>(initialRun);
  const [phase, setPhase] = useState<"idle" | "searching" | "processing">("idle");
  const [error, setError] = useState<string | null>(null);
  const stopRef = useRef(false);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const q = new URLSearchParams({ location, category, max_results: maxResults || "1" });
        setEstimate(await api<Estimate>(`/api/leads/discover/estimate?${q}`));
      } catch {
        setEstimate(null);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [location, category, maxResults]);

  const processLoop = useCallback(
    async (start: RunProgress) => {
      let current = start;
      setPhase("processing");
      stopRef.current = false;
      try {
        while (current.status === "processing" && !stopRef.current) {
          const res = await api<{ run: RunProgress }>(`/api/leads/discover/${current.id}/step`, { method: "POST" });
          current = res.run;
          setRun(current);
        }
      } catch (err) {
        setError(`${(err as Error).message} — je kunt de zoekactie hervatten.`);
      } finally {
        setPhase("idle");
        router.replace(`${pathname}?run=${current.id}`, { scroll: false });
        router.refresh();
      }
    },
    [pathname, router],
  );

  async function onSearch(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPhase("searching");
    setRun(null);
    try {
      const res = await api<{ run: RunProgress }>("/api/leads/discover", {
        method: "POST",
        json: { location, radius_km: radius, category: category || null, max_results: maxResults },
      });
      setRun(res.run);
      await processLoop(res.run);
    } catch (err) {
      setError((err as Error).message);
      setPhase("idle");
    }
  }

  async function onCancel() {
    stopRef.current = true;
    if (run) {
      try {
        const res = await api<{ run: RunProgress }>(`/api/leads/discover/${run.id}/cancel`, { method: "POST" });
        setRun(res.run);
      } catch (err) {
        setError((err as Error).message);
      }
    }
  }

  const busy = phase !== "idle";
  const pct = run && run.total_candidates > 0 ? Math.round((run.processed / run.total_candidates) * 100) : run?.status === "completed" ? 100 : 0;
  const plan = estimate?.plan;

  return (
    <div className="space-y-4">
      <form onSubmit={onSearch} className="card space-y-4 p-5">
        {demo && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            DEMO_MODE staat aan: zoekacties gebruiken een nep-dataset (gemarkeerd met [DEMO]) en kosten niets.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="d-location" className="label">Locatie</label>
            <input id="d-location" className="input" value={location} onChange={(e) => setLocation(e.target.value)} required disabled={busy} />
          </div>
          <div>
            <label htmlFor="d-radius" className="label">Radius (km)</label>
            <input id="d-radius" type="number" min={1} max={200} className="input" value={radius} onChange={(e) => setRadius(e.target.value)} required disabled={busy} />
          </div>
          <div>
            <label htmlFor="d-category" className="label">Categorie</label>
            <select id="d-category" className="input" value={category} onChange={(e) => setCategory(e.target.value)} disabled={busy}>
              <option value="">Alle categorieën ({categories.length})</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="d-max" className="label">Max resultaten</label>
            <input id="d-max" type="number" min={1} max={defaults.max_limit} className="input" value={maxResults} onChange={(e) => setMaxResults(e.target.value)} required disabled={busy} />
            <p className="hint">Limiet: {defaults.max_limit} (Instellingen)</p>
          </div>
        </div>

        {plan && (
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700" data-testid="cost-estimate">
            <span className="font-medium">Verwachte kosten:</span>{" "}
            {estimate?.demo ? (
              <>€0 — demo-modus ({plan.requests} gesimuleerde requests)</>
            ) : (
              <>
                ±{plan.requests} Google Places-requests ≈ <strong>${plan.estimatedCostUsd.toFixed(2)}</strong>
                {" "}(vóór gratis tegoed), max. {plan.maxResultsReachable} resultaten, max. {estimate?.maxWebsiteChecks} website-checks (gratis).
              </>
            )}
            {Number(radius) > 50 && <span className="block text-xs text-amber-700">Google zoekt rond max. 50 km; verder weg wordt achteraf gefilterd.</span>}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className="btn-primary" disabled={busy}>
            {phase === "searching" ? "Zoeken…" : phase === "processing" ? "Verwerken…" : "Zoek bedrijven"}
          </button>
          {busy && (
            <button type="button" className="btn-secondary" onClick={onCancel}>
              Stoppen
            </button>
          )}
          {!busy && run?.status === "processing" && (
            <button type="button" className="btn-secondary" onClick={() => processLoop(run)}>
              Zoekactie hervatten
            </button>
          )}
        </div>
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      </form>

      {(busy || run) && (
        <section className="card space-y-3 p-5" aria-live="polite" data-testid="discovery-progress">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">
              {phase === "searching"
                ? "Bedrijven zoeken…"
                : run?.status === "completed"
                  ? "Search completed"
                  : run?.status === "failed"
                    ? "Zoekactie mislukt"
                    : run?.status === "cancelled"
                      ? "Zoekactie gestopt"
                      : "Websites controleren en scoren…"}
            </h2>
            {run && (
              <span className="text-xs text-slate-500">
                {run.location} · {run.radius_km} km · {run.demo ? "DEMO" : `${run.places_requests} API-requests`}
              </span>
            )}
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div
              className={`h-full rounded-full transition-all ${phase === "searching" ? "w-1/3 animate-pulse bg-indigo-400" : "bg-indigo-600"}`}
              style={phase === "searching" ? undefined : { width: `${pct}%` }}
            />
          </div>
          {run && (
            <>
              <p className="text-xs text-slate-500">
                {run.processed} van {run.total_candidates} verwerkt
                {run.skipped_closed > 0 && ` · ${run.skipped_closed} permanent gesloten overgeslagen`}
                {run.outside_radius > 0 && ` · ${run.outside_radius} buiten radius`}
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
                <Counter label="Gevonden" value={run.found} />
                <Counter label="Nieuw" value={run.new_count} tone="text-indigo-700" />
                <Counter label="Duplicates" value={run.duplicates} />
                <Counter label="Geen website" value={run.no_website} tone="text-emerald-700" />
                <Counter label="Slechte website" value={run.poor_website} tone="text-amber-700" />
                <Counter label="Goede website" value={run.good_website} />
                <Counter label="Needs review" value={run.needs_review} tone="text-orange-700" />
                <Counter label="Fouten" value={run.errors} tone={run.errors ? "text-rose-700" : ""} />
              </div>
              {run.error && <p className="text-sm text-rose-700">{run.error}</p>}
            </>
          )}
        </section>
      )}
    </div>
  );
}
