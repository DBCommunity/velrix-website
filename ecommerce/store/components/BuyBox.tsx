"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "./CartProvider";

type Opt = { sku: string; name: string; short: string; price: string; compare?: string; badge?: string };

export function BuyBox({ options, defaultSku }: { options: Opt[]; defaultSku: string }) {
  const [sku, setSku] = useState(defaultSku);
  const [qty, setQty] = useState(1);
  const { add } = useCart();
  const router = useRouter();
  const selected = options.find((o) => o.sku === sku)!;
  const buy = () => { add(sku, qty); router.push("/cart"); };

  return (
    <div>
      <div className="options" role="group" aria-label="Choose an option">
        {options.map((o) => (
          <button key={o.sku} type="button" className="option" aria-pressed={o.sku === sku} onClick={() => setSku(o.sku)}>
            <span><strong>{o.name}</strong>{o.badge && <span className="save">{o.badge}</span>}<small>{o.short}</small></span>
            <span style={{ textAlign: "right", whiteSpace: "nowrap" }}>
              <strong>{o.price}</strong>{o.compare && <small style={{ textDecoration: "line-through" }}>{o.compare}</small>}
            </span>
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div className="qty" aria-label="Quantity">
          <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Decrease quantity">−</button>
          <span aria-live="polite">{qty}</span>
          <button type="button" onClick={() => setQty((q) => Math.min(10, q + 1))} aria-label="Increase quantity">+</button>
        </div>
        <button className="btn" style={{ flex: 1 }} onClick={buy}>Add to cart · {selected.price}</button>
      </div>
      <div className="sticky-buy"><strong>{selected.price}</strong><button className="btn" onClick={buy}>Add to cart</button></div>
    </div>
  );
}
