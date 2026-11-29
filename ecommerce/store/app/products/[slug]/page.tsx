import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BuyBox } from "@/components/BuyBox";
import { FountainArt } from "@/components/FountainArt";
import { brand } from "@/lib/brand";
import { faqs } from "@/lib/faq";
import { formatUsd, getProduct, products } from "@/lib/products";

export function generateStaticParams() { return products.map((p) => ({ slug: p.slug })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = getProduct((await params).slug);
  return p ? { title: p.name, description: p.short } : {};
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const product = getProduct((await params).slug);
  if (!product) notFound();
  const isFountain = product.sku === "PW-KIT" || product.sku === "PW-FLOW";
  const options = (isFountain ? products.filter((p) => p.sku === "PW-KIT" || p.sku === "PW-FLOW") : [product]).map((p) => ({
    sku: p.sku, name: p.name, short: p.short, price: formatUsd(p.priceCents),
    compare: p.compareAtCents ? formatUsd(p.compareAtCents) : undefined,
    badge: p.compareAtCents ? `Save ${formatUsd(p.compareAtCents - p.priceCents)}` : undefined,
  }));
  const jsonLd = {
    "@context": "https://schema.org", "@type": "Product", name: product.name, description: product.short, brand: brand.name,
    offers: { "@type": "Offer", priceCurrency: "USD", price: (product.priceCents / 100).toFixed(2), availability: "https://schema.org/InStock" },
  };

  return (
    <div className="product">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="wrap grid">
        <div className="art"><FountainArt /></div>
        <div>
          <h1 style={{ fontSize: "clamp(30px,4.5vw,42px)", letterSpacing: "-.02em", lineHeight: 1.1, margin: "0 0 10px" }}>{product.name}</h1>
          <p style={{ color: "var(--muted)", fontSize: 18, margin: "0 0 14px" }}>{product.short}</p>
          <p style={{ margin: 0 }}>
            <span className="price">{formatUsd(product.priceCents)}</span>
            {product.compareAtCents && <span className="compare">{formatUsd(product.compareAtCents)}</span>}
          </p>
          <BuyBox options={options} defaultSku={product.sku} />
          <ul className="trust">
            <li>Free U.S. shipping ({brand.shipping.deliveryDays})</li>
            <li>{brand.returnWindowDays}-day happy-cat guarantee</li>
            <li>Secure checkout by Stripe</li>
          </ul>
          {product.includes && (<><h2 style={{ fontSize: 20, marginTop: 28 }}>What&apos;s included</h2><ul className="includes">{product.includes.map((i) => <li key={i}>{i}</li>)}</ul></>)}
          {isFountain && (
            <>
              <h2 style={{ fontSize: 20, marginTop: 28 }}>Specs</h2>
              <ul className="includes">
                <li>Capacity: approx. 3 L</li><li>Power: rechargeable battery + USB-C (cable included)</li>
                <li>Modes: motion-sensor (battery) / continuous (plugged in)</li><li>Filter: replaceable, swap every 3–4 weeks</li>
              </ul>
              <p className="note">Final specs are confirmed after our sample testing and will be updated before launch.</p>
            </>
          )}
          <h2 style={{ fontSize: 20, marginTop: 28 }}>FAQ</h2>
          {faqs.slice(0, 5).map((f) => (<details className="faq" key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>))}
        </div>
      </div>
    </div>
  );
}
