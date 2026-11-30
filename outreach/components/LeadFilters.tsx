"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { COMPANY_STATUSES, STATUS_LABELS } from "@/lib/statuses";

export function LeadFilters({ categories }: { categories: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("search") ?? "");

  function update(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`${pathname}?${next.toString()}`);
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get("search") ?? "") !== search) update("search", search);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  return (
    <div className="flex flex-wrap gap-2">
      <input
        type="search"
        placeholder="Zoek op naam, plaats of e-mail…"
        className="input w-full sm:w-64"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        aria-label="Zoeken"
      />
      <select
        className="input w-auto"
        value={params.get("status") ?? ""}
        onChange={(e) => update("status", e.target.value)}
        aria-label="Status"
      >
        <option value="">Alle statussen (excl. overgeslagen)</option>
        {COMPANY_STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABELS[s]}
          </option>
        ))}
      </select>
      <select
        className="input w-auto"
        value={params.get("category") ?? ""}
        onChange={(e) => update("category", e.target.value)}
        aria-label="Categorie"
      >
        <option value="">Alle categorieën</option>
        {categories.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <select
        className="input w-auto"
        value={params.get("sort") ?? "score"}
        onChange={(e) => update("sort", e.target.value === "score" ? "" : e.target.value)}
        aria-label="Sorteren"
      >
        <option value="score">Hoogste score eerst</option>
        <option value="newest">Nieuwste eerst</option>
        <option value="name">Naam A-Z</option>
      </select>
    </div>
  );
}
