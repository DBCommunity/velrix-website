/** "Kapsalon Één & Co!" -> "kapsalon-een-co" */
export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " en ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

/** Sleutel om dubbele bedrijven te herkennen: genormaliseerde naam + postcode of plaats. */
export function dedupeKey(name: string, postalCode?: string | null, city?: string | null): string {
  const n = slugify(name)
    .replace(/-(bv|b-v|vof|v-o-f|eenmanszaak)$/g, "")
    .replace(/-/g, "");
  const loc = (postalCode ?? "").replace(/\s+/g, "").toLowerCase() || slugify(city ?? "");
  return `${n}|${loc}`;
}

/** Domein uit e-mailadres of URL, zonder www. */
export function domainOf(value: string): string | null {
  const v = value.trim().toLowerCase();
  if (v.includes("@")) return v.split("@").pop() || null;
  try {
    const url = new URL(v.startsWith("http") ? v : `https://${v}`);
    return url.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
