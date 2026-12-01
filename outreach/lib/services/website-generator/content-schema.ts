/**
 * Schema voor de door AI geschreven teksten. De AI levert ALLEEN teksten en
 * stijlkeuzes; contactgegevens, adres, openingstijden en beoordelingen worden
 * nooit door de AI geschreven maar rechtstreeks uit de database gerenderd.
 *
 * Gebruikt zod/v4 omdat de structured-outputs-helper van de Anthropic SDK dat vereist.
 */
import * as z from "zod/v4";
import { FONT_PAIR_IDS, LAYOUTS, PALETTE_IDS } from "./profiles";

const text = (min: number, max: number) => z.string().min(min).max(max);

export const SiteContentSchema = z.object({
  meta: z.object({
    title: text(10, 70).describe("SEO-titel: bedrijfsnaam + branche + plaats, max. 60 tekens"),
    description: text(50, 170).describe("Meta description, 120-160 tekens"),
  }),
  hero: z.object({
    headline: text(5, 90).describe("Korte, krachtige kop. Geen bedrijfsnaam herhalen als dat onnatuurlijk is."),
    subheadline: text(20, 220),
    ctaLabel: text(3, 40).describe("Tekst op de hoofdknop, bijv. 'Maak een afspraak'"),
  }),
  about: z.object({
    title: text(3, 60),
    paragraphs: z.array(text(40, 600)).min(1).max(2),
  }),
  services: z.object({
    title: text(3, 60),
    intro: text(10, 240),
    items: z
      .array(z.object({ name: text(2, 50), description: text(10, 200) }))
      .min(3)
      .max(6),
  }),
  usps: z.object({
    title: text(3, 60),
    items: z
      .array(z.object({ title: text(2, 50), text: text(10, 200) }))
      .min(3)
      .max(3),
  }),
  closing: z.object({
    title: text(5, 80),
    text: text(10, 240),
  }),
  style: z.object({
    palette: z.enum(PALETTE_IDS),
    fontPair: z.enum(FONT_PAIR_IDS),
    layout: z.enum(LAYOUTS),
  }),
});

export type SiteContent = z.infer<typeof SiteContentSchema>;

/** Alle door de AI geschreven teksten als platte lijst (voor de claims-controle). */
export function contentStrings(c: SiteContent): { path: string; value: string }[] {
  const out: { path: string; value: string }[] = [];
  const walk = (v: unknown, path: string) => {
    if (typeof v === "string") out.push({ path, value: v });
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (k !== "style") walk(x, path ? `${path}.${k}` : k);
  };
  walk(c, "");
  return out;
}
