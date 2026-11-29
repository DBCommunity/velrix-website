import type { MetadataRoute } from "next";
import { brand } from "@/lib/brand";
import { products } from "@/lib/products";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["", "/about", "/faq", "/contact", "/shipping", "/returns", "/privacy", "/terms"];
  return [...pages.map((p) => ({ url: `${brand.url}${p}` })), ...products.map((p) => ({ url: `${brand.url}/products/${p.slug}` }))];
}
