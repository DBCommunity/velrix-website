import { getBySku } from "./products";

export type CartLine = { sku: string; qty: number };
export const MAX_QTY = 10;

/** Validates untrusted cart input against the catalog. */
export function sanitizeCart(input: unknown): CartLine[] {
  if (!Array.isArray(input)) return [];
  const lines: CartLine[] = [];
  for (const raw of input.slice(0, 20)) {
    const sku = typeof raw?.sku === "string" ? raw.sku : "";
    const qty = Math.floor(Number(raw?.qty));
    if (!getBySku(sku) || !Number.isFinite(qty) || qty < 1) continue;
    const existing = lines.find((l) => l.sku === sku);
    if (existing) existing.qty = Math.min(MAX_QTY, existing.qty + qty);
    else lines.push({ sku, qty: Math.min(MAX_QTY, qty) });
  }
  return lines;
}

export const encodeCart = (lines: CartLine[]) => lines.map((l) => `${l.sku}:${l.qty}`).join(",");
export const decodeCart = (s: string) =>
  sanitizeCart(s.split(",").map((part) => { const [sku, qty] = part.split(":"); return { sku, qty }; }));
