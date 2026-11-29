"use client";
import { createContext, useContext, useEffect, useState } from "react";

type Line = { sku: string; qty: number };
type Ctx = { lines: Line[]; add: (sku: string, qty?: number) => void; setQty: (sku: string, qty: number) => void; clear: () => void; count: number };
const CartCtx = createContext<Ctx | null>(null);
const KEY = "pw_cart_v1";

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<Line[]>([]);
  useEffect(() => {
    try { const raw = localStorage.getItem(KEY); if (raw) setLines(JSON.parse(raw)); } catch {}
  }, []);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(lines)); } catch {} }, [lines]);

  const add = (sku: string, qty = 1) =>
    setLines((ls) => {
      const found = ls.find((l) => l.sku === sku);
      return found ? ls.map((l) => (l.sku === sku ? { ...l, qty: Math.min(10, l.qty + qty) } : l)) : [...ls, { sku, qty }];
    });
  const setQty = (sku: string, qty: number) =>
    setLines((ls) => (qty <= 0 ? ls.filter((l) => l.sku !== sku) : ls.map((l) => (l.sku === sku ? { ...l, qty: Math.min(10, qty) } : l))));
  const clear = () => setLines([]);
  const count = lines.reduce((n, l) => n + l.qty, 0);
  return <CartCtx.Provider value={{ lines, add, setQty, clear, count }}>{children}</CartCtx.Provider>;
}

export function useCart() {
  const ctx = useContext(CartCtx);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}

export function CartCount() {
  const { count } = useCart();
  return <>Cart ({count})</>;
}

export function getUtm(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const p = new URLSearchParams(window.location.search);
  const out: Record<string, string> = {};
  for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content"]) { const v = p.get(k); if (v) out[k] = v.slice(0, 80); }
  try {
    if (Object.keys(out).length) sessionStorage.setItem("pw_utm", JSON.stringify(out));
    else return JSON.parse(sessionStorage.getItem("pw_utm") ?? "{}");
  } catch {}
  return out;
}
