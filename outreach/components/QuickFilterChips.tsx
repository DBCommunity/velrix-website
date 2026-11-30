"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

export const QUICK_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: "no_website", label: "Geen website" },
  { value: "poor_website", label: "Slechte website" },
  { value: "score_80", label: "Lead score > 80" },
  { value: "score_60", label: "Lead score > 60" },
  { value: "NEEDS_REVIEW", label: "Needs review" },
  { value: "SAFE_TO_REVIEW", label: "Safe to review" },
  { value: "DO_NOT_CONTACT", label: "Do not contact" },
  { value: "no_email", label: "Geen e-mail" },
];

export function QuickFilterChips() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const active = params.get("filter") ?? "";

  function select(value: string) {
    const next = new URLSearchParams(params.toString());
    if (value && value !== active) next.set("filter", value);
    else next.delete("filter");
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Snelfilters">
      {QUICK_FILTER_OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => select(o.value)}
          aria-pressed={active === o.value}
          className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
            active === o.value
              ? "border-indigo-600 bg-indigo-600 text-white"
              : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
