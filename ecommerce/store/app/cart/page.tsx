"use client";
import Link from "next/link";
import { useState } from "react";
import { getUtm, useCart } from "@/components/CartProvider";
import { formatUsd, getBySku, products } from "@/lib/products";

export default function CartPage() {
  const { lines, setQty, add } = useCart();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const rows = lines.map((l) => ({ ...l, p: getBySku(l.sku) })).filter((r) => r.p);
  const subtotal = rows.reduce((s, r) => s + r.p!.priceCents * r.qty, 0);
  const hasFountain = lines.some((l) => l.sku === "PW-KIT" || l.sku === "PW-FLOW");
  const upsells = products.filter((p) => (p.sku === "PW-FILTER6" || p.sku === "PW-MAT") && !lines.some((l) => l.sku === p.sku));

  async function checkout() {
    setLoading(true); setError("");
    try {
      const res = await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: lines, utm: getUtm() }) });
      const json = await res.json();
      if (json.url) window.location.href = json.url; else setError(json.error ?? "Checkout failed. Please try again.");
    } catch { setError("Checkout failed. Please try again."); }
    setLoading(false);
  }

  return (
    <div className="wrap prose">
      <h1>Your cart</h1>
      {!rows.length ? (
        <p>Your cart is empty. <Link href="/products/flow-starter-kit">Shop the Starter Kit →</Link></p>
      ) : (
        <>
          {rows.map((r) => (
            <div className="cart-row" key={r.sku}>
              <div><strong>{r.p!.name}</strong><br /><small style={{ color: "var(--muted)" }}>{formatUsd(r.p!.priceCents)} each</small></div>
              <div className="qty">
                <button onClick={() => setQty(r.sku, r.qty - 1)} aria-label={`Decrease ${r.p!.name}`}>−</button><span>{r.qty}</span>
                <button onClick={() => setQty(r.sku, r.qty + 1)} aria-label={`Increase ${r.p!.name}`}>+</button>
              </div>
              <strong>{formatUsd(r.p!.priceCents * r.qty)}</strong>
            </div>
          ))}
          {hasFountain && upsells.length > 0 && (
            <div className="card" style={{ marginTop: 20 }}>
              <strong>Add-ons for Flow</strong>
              {upsells.map((u) => (
                <div key={u.sku} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginTop: 12 }}>
                  <span>{u.name} — {formatUsd(u.priceCents)}</span>
                  <button className="btn secondary" style={{ minHeight: 40, padding: "0 16px", fontSize: 15 }} onClick={() => add(u.sku)}>Add</button>
                </div>
              ))}
            </div>
          )}
          <div className="summary"><span>Subtotal</span><span>{formatUsd(subtotal)}</span></div>
          <p style={{ color: "var(--muted)", marginTop: -8 }}>Free U.S. shipping. Taxes calculated at checkout where applicable.</p>
          {error && <p className="msg err" role="alert">{error}</p>}
          <button className="btn block" onClick={checkout} disabled={loading}>{loading ? "Redirecting…" : "Secure checkout"}</button>
        </>
      )}
    </div>
  );
}
