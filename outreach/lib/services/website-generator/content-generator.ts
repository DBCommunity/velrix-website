/**
 * Content-generatoren:
 * - AnthropicContentGenerator: schrijft de teksten met Claude (structured outputs,
 *   gevalideerd met een Zod-schema). Krijgt uitsluitend echte, publieke feiten.
 * - DemoContentGenerator: deterministische teksten zonder AI (DEMO_MODE en tests).
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { ConfigError } from "@/lib/env";
import { SiteContentSchema, type SiteContent } from "./content-schema";
import { CTA_LABELS, hashString, type IndustryProfile } from "./profiles";

export interface GenerationFacts {
  businessName: string;
  category: string | null;
  city: string | null;
  description: string | null;
  existingSiteTitle: string | null;
  existingSiteDescription: string | null;
  rating: number | null;
  reviewCount: number | null;
  hasPhone: boolean;
  hasEmail: boolean;
  hasOpeningHours: boolean;
}

export interface GenerationInput {
  facts: GenerationFacts;
  profile: IndustryProfile;
  /** Problemen uit de vorige QA-ronde (bij een reparatiepoging). */
  feedback?: string[];
  variantSeed: string;
}

export interface GenerationResult {
  content: SiteContent;
  model: string;
  generator: "anthropic" | "demo" | "test";
  inputTokens: number;
  outputTokens: number;
}

export interface ContentGenerator {
  readonly kind: "anthropic" | "demo" | "test";
  generate(input: GenerationInput): Promise<GenerationResult>;
}

/** Fout die niet met een nieuwe poging op te lossen is (configuratie, weigering). */
export class GenerationError extends Error {
  constructor(
    message: string,
    public retryable: boolean,
  ) {
    super(message);
    this.name = "GenerationError";
  }
}

export const SYSTEM_PROMPT = `Je bent een ervaren Nederlandse webcopywriter. Je schrijft de teksten voor een one-page voorbeeldwebsite van een lokaal bedrijf.

Harde regels — overtreding betekent dat de website wordt afgekeurd:
1. Schrijf in natuurlijk, helder Nederlands. Spreek de bezoeker aan met "u" of "je", consequent per website.
2. Gebruik ALLEEN de feiten die je krijgt. Verzin niets. Dus GEEN:
   - jaartallen, "sinds ...", aantallen jaren ervaring
   - prijzen, kortingen, percentages, aantallen klanten
   - keurmerken, certificaten, erkenningen (zoals BOVAG, RDW, NVM), awards, lidmaatschappen
   - garanties, "beste/goedkoopste/nummer 1"-claims, superlatieven over prestaties
   - namen van medewerkers of eigenaren
   - reviews, citaten of testimonials
   - merken, producten of specialisaties die niet in de feiten staan
3. Zet GEEN telefoonnummers, e-mailadressen, adressen of openingstijden in je teksten. Die worden apart en exact uit de database getoond.
4. Diensten: noem alleen diensten die in de feiten staan, of algemene kernactiviteiten die letterlijk uit de branche volgen (de lijst "kernactiviteiten"). Formuleer ze bescheiden en beschrijvend, zonder beloftes.
5. Geen placeholders, geen haakjes-tekst zoals [naam], geen Engelse opvultekst.
6. Kies stijl (palet, lettertypes, layout) uitsluitend uit de toegestane opties.

Toon: warm, professioneel en lokaal. Korte zinnen. Concreet over wat de bezoeker kan doen (langskomen, bellen, een afspraak maken), zonder te overdrijven.`;

export function buildUserPrompt(input: GenerationInput): string {
  const { facts, profile } = input;
  const lines = [
    `Schrijf de websiteteksten voor dit bedrijf.`,
    ``,
    `FEITEN (alleen deze mag je gebruiken):`,
    JSON.stringify(
      {
        bedrijfsnaam: facts.businessName,
        branche: facts.category ?? profile.label,
        plaats: facts.city,
        beschrijving_van_het_bedrijf: facts.description,
        titel_huidige_website: facts.existingSiteTitle,
        omschrijving_huidige_website: facts.existingSiteDescription,
        google_beoordeling: facts.rating,
        aantal_google_reviews: facts.reviewCount,
        telefoon_bekend: facts.hasPhone,
        email_bekend: facts.hasEmail,
        openingstijden_bekend: facts.hasOpeningHours,
      },
      null,
      2,
    ),
    ``,
    `KERNACTIVITEITEN die uit de branche volgen (mag je noemen): ${profile.coreActivities.join(", ") || "geen — beschrijf de dienstverlening algemeen"}`,
    `GEWENSTE HOOFDACTIE voor bezoekers: "${CTA_LABELS[profile.ctaKind]}" (je mag de knoptekst licht variëren).`,
    `TOEGESTANE STIJL: palet ${profile.palettes.join(" | ")}; lettertypes ${profile.fonts.join(" | ")}; layout ${profile.layouts.join(" | ")}.`,
    `Variatiecode (kies daarmee een andere invalshoek dan standaard): ${input.variantSeed}`,
  ];
  if (input.feedback?.length) {
    lines.push(
      ``,
      `DE VORIGE VERSIE IS AFGEKEURD door de kwaliteitscontrole. Los precies deze problemen op en houd de rest zo goed mogelijk:`,
      ...input.feedback.map((f) => `- ${f}`),
    );
  }
  return lines.join("\n");
}

export interface AnthropicGeneratorOptions {
  model: string;
  apiKey?: string;
  /** Alleen voor tests: eigen fetch-implementatie. */
  fetch?: typeof fetch;
  maxRetries?: number;
}

export class AnthropicContentGenerator implements ContentGenerator {
  readonly kind = "anthropic" as const;
  private client: Anthropic;
  private model: string;

  constructor(opts: AnthropicGeneratorOptions) {
    const apiKey = opts.apiKey ?? process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new ConfigError(
        "ANTHROPIC_API_KEY ontbreekt. Zet hem in .env.local (zie README → Fase 3 setup) of gebruik DEMO_MODE=true.",
      );
    }
    this.client = new Anthropic({ apiKey, fetch: opts.fetch, maxRetries: opts.maxRetries ?? 2, timeout: 120_000 });
    this.model = opts.model;
  }

  async generate(input: GenerationInput): Promise<GenerationResult> {
    let response;
    try {
      response = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: 16000,
        // Bij een weigering door de veiligheidsclassifiers automatisch een ander model laten proberen.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium", format: betaZodOutputFormat(SiteContentSchema) },
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: buildUserPrompt(input) }],
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
        throw new GenerationError(`Anthropic API weigert de key (${err.status}). Controleer ANTHROPIC_API_KEY.`, false);
      }
      if (err instanceof Anthropic.BadRequestError || err instanceof Anthropic.NotFoundError) {
        throw new GenerationError(`Anthropic API: ongeldig verzoek (${err.status}): ${err.message}`, false);
      }
      if (err instanceof Anthropic.RateLimitError) {
        throw new GenerationError("Anthropic API: rate limit bereikt. Probeer het later opnieuw.", true);
      }
      if (err instanceof Anthropic.APIError) {
        throw new GenerationError(`Anthropic API-fout${err.status ? ` (${err.status})` : ""}: ${err.message}`, true);
      }
      // Ongeldige/afgebroken JSON wordt door de SDK als gewone Error gegooid → nieuwe poging.
      throw new GenerationError(`AI-uitvoer kon niet verwerkt worden: ${(err as Error).message}`, true);
    }

    if (response.stop_reason === "refusal") {
      throw new GenerationError("Het model weigerde deze opdracht (ook na fallback). Handmatige controle nodig.", false);
    }
    if (response.stop_reason === "max_tokens") {
      throw new GenerationError("AI-uitvoer werd afgekapt (max_tokens).", true);
    }
    const parsed = response.parsed_output;
    if (!parsed) throw new GenerationError("AI-uitvoer voldeed niet aan het schema.", true);

    return {
      content: parsed,
      model: response.model,
      generator: "anthropic",
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };
  }
}

// ---------------------------------------------------------------------------
// Demo-generator: nette, generieke teksten zonder verzonnen feiten.
// ---------------------------------------------------------------------------

const DEMO_SERVICES: Record<string, [string, string][]> = {
  barber: [["Knippen", "Een verzorgde coupe die bij u past, met aandacht voor de details."], ["Baard trimmen", "Uw baard netjes in model, strak afgewerkt."], ["Scheren", "Een gladde scheerbeurt in een ontspannen sfeer."]],
  kapper: [["Knippen", "Een kapsel dat bij u en uw dagelijkse routine past."], ["Föhnen en stylen", "Een verzorgde look, voor elke dag of een speciale gelegenheid."], ["Kleuren", "Advies over kleur en een resultaat dat bij u past."]],
  beauty: [["Behandelingen op afspraak", "Tijd en aandacht voor u, in een rustige omgeving."], ["Persoonlijk advies", "We bespreken vooraf wat u wilt en wat bij u past."], ["Ontspannen sfeer", "Even helemaal tot rust komen tijdens uw behandeling."]],
  garage: [["Onderhoud", "Regelmatig onderhoud houdt uw auto betrouwbaar en veilig."], ["Reparatie", "Klachten aan uw auto? We kijken wat er nodig is."], ["Advies", "Eerlijk advies over wat nu nodig is en wat kan wachten."]],
  horeca: [["Lunch en diner", "Kom langs voor een moment van rust en goed eten."], ["Gezellige sfeer", "Een plek om samen te komen."], ["Reserveren", "Bel ons om een tafel te reserveren."]],
  default: [["Persoonlijke aanpak", "We luisteren eerst naar wat u nodig heeft."], ["Lokaal en bereikbaar", "Dichtbij en makkelijk te bereiken."], ["Duidelijke afspraken", "U weet vooraf waar u aan toe bent."]],
};

export class DemoContentGenerator implements ContentGenerator {
  readonly kind = "demo" as const;

  async generate(input: GenerationInput): Promise<GenerationResult> {
    const { facts, profile } = input;
    const h = hashString(input.variantSeed);
    const where = facts.city ? ` in ${facts.city}` : "";
    const branche = facts.category ?? profile.label;
    const services = DEMO_SERVICES[profile.key] ?? DEMO_SERVICES.default;
    const content: SiteContent = {
      meta: {
        title: `${facts.businessName} – ${branche}${where}`.slice(0, 68),
        description: `${facts.businessName} is uw ${branche}${where}. Bekijk wat we doen, waar u ons vindt en neem eenvoudig contact op.`.slice(0, 168),
      },
      hero: {
        headline: `Uw ${/lokale/i.test(branche) ? "" : "vertrouwde "}${branche}${where}`,
        subheadline: `Welkom bij ${facts.businessName}. Hier leest u wat we voor u kunnen doen en hoe u ons eenvoudig bereikt.`,
        ctaLabel: CTA_LABELS[profile.ctaKind],
      },
      about: {
        title: `Over ${facts.businessName}`,
        paragraphs: [
          facts.description?.trim().length && facts.description.trim().length >= 40
            ? facts.description.trim().slice(0, 590)
            : `${facts.businessName} is een ${/lokale/i.test(branche) ? "" : "lokale "}${branche}${where}. We helpen u graag persoonlijk verder en nemen de tijd voor uw vraag.`,
        ],
      },
      services: {
        title: "Wat we voor u doen",
        intro: "Een overzicht van onze dienstverlening. Heeft u een vraag? Neem gerust contact op.",
        items: services.map(([name, description]) => ({ name, description })),
      },
      usps: {
        title: "Waarom klanten voor ons kiezen",
        items: [
          { title: "Persoonlijk", text: "U heeft direct contact en we denken met u mee." },
          { title: "Dichtbij", text: `Een vertrouwd adres${where}, makkelijk te bereiken.` },
          { title: "Duidelijk", text: "Heldere communicatie, zodat u weet waar u aan toe bent." },
        ],
      },
      closing: {
        title: "Kom in contact",
        text: "Heeft u een vraag of wilt u langskomen? We horen graag van u.",
      },
      style: {
        palette: profile.palettes[h % profile.palettes.length],
        fontPair: profile.fonts[(h >>> 3) % profile.fonts.length],
        layout: profile.layouts[(h >>> 6) % profile.layouts.length],
      },
    };
    return { content: SiteContentSchema.parse(content), model: "demo", generator: "demo", inputTokens: 0, outputTokens: 0 };
  }
}
