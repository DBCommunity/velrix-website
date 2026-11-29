// Server-trusted catalog. Prices are in USD cents; the client never decides prices.
export type Product = {
  sku: string;
  slug: string;
  name: string;
  short: string;
  priceCents: number;
  compareAtCents?: number;
  /** Estimated landed cost (product + shipping to customer), for profit reporting. */
  estCostCents: number;
  supplierVariantId?: string; // filled in once the supplier account exists
  includes?: string[];
  hero?: boolean;
};

export const products: Product[] = [
  {
    sku: "PW-KIT",
    slug: "flow-starter-kit",
    name: "Flow Fountain Starter Kit",
    short: "Cordless fountain + 6 extra filters + splash-proof silicone mat.",
    priceCents: 5900,
    compareAtCents: 7600,
    estCostCents: 2900,
    includes: ["Flow cordless fountain (3L)", "7 filters total (≈6 months)", "Silicone splash mat", "USB-C cable"],
    hero: true,
  },
  {
    sku: "PW-FLOW",
    slug: "flow-cordless-fountain",
    name: "Flow Cordless Fountain",
    short: "Battery-powered 3L water fountain with motion sensor. Place it anywhere.",
    priceCents: 4900,
    estCostCents: 2400,
    includes: ["Flow cordless fountain (3L)", "1 filter", "USB-C cable"],
  },
  {
    sku: "PW-FILTER6",
    slug: "replacement-filters-6-pack",
    name: "Replacement Filters (6-pack)",
    short: "Fresh filters for Flow. Swap every 3–4 weeks.",
    priceCents: 1499,
    estCostCents: 350,
  },
  {
    sku: "PW-MAT",
    slug: "silicone-splash-mat",
    name: "Silicone Splash Mat",
    short: "Raised-edge mat that keeps floors dry around bowls and fountains.",
    priceCents: 1200,
    estCostCents: 300,
  },
];

export const getProduct = (slug: string) => products.find((p) => p.slug === slug);
export const getBySku = (sku: string) => products.find((p) => p.sku === sku);
export const formatUsd = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
