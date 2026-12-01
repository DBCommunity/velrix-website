/**
 * Branche-profielen: per type bedrijf een eigen opbouw, CTA, beeldtaal en
 * kleurpaletten. De AI schrijft de teksten; feiten (naam, telefoon, adres,
 * openingstijden, beoordeling) komen altijd rechtstreeks uit de database.
 */

export type SectionId = "services" | "usps" | "reviews" | "hours" | "location" | "about" | "closing";

export interface Palette {
  id: string;
  bg: string;
  surface: string;
  text: string;
  muted: string;
  primary: string;
  primaryText: string;
  accent: string;
  heroBg: string;
  heroText: string;
}

export const PALETTES: Record<string, Palette> = {
  "graphite-amber": { id: "graphite-amber", bg: "#f7f7f5", surface: "#ffffff", text: "#1c1f24", muted: "#5b616b", primary: "#e8a317", primaryText: "#1c1f24", accent: "#2b3038", heroBg: "#1c1f24", heroText: "#ffffff" },
  "navy-steel": { id: "navy-steel", bg: "#f4f6f9", surface: "#ffffff", text: "#13233a", muted: "#556275", primary: "#1f5fbf", primaryText: "#ffffff", accent: "#13233a", heroBg: "#13233a", heroText: "#ffffff" },
  "rose-cream": { id: "rose-cream", bg: "#fbf7f4", surface: "#ffffff", text: "#2d2226", muted: "#6e5f64", primary: "#b5546f", primaryText: "#ffffff", accent: "#f1e3dd", heroBg: "#f1e3dd", heroText: "#2d2226" },
  "black-gold": { id: "black-gold", bg: "#f6f4ef", surface: "#ffffff", text: "#141414", muted: "#5e5a52", primary: "#b8923a", primaryText: "#141414", accent: "#141414", heroBg: "#141414", heroText: "#f6f4ef" },
  "sage-sand": { id: "sage-sand", bg: "#f6f5f0", surface: "#ffffff", text: "#20302a", muted: "#5a6660", primary: "#3f7a62", primaryText: "#ffffff", accent: "#e4ebe4", heroBg: "#e4ebe4", heroText: "#20302a" },
  "terracotta": { id: "terracotta", bg: "#fbf6f1", surface: "#ffffff", text: "#2e1f17", muted: "#6c5a50", primary: "#c0582f", primaryText: "#ffffff", accent: "#f3e2d4", heroBg: "#2e1f17", heroText: "#fbf6f1" },
  "forest": { id: "forest", bg: "#f4f7f2", surface: "#ffffff", text: "#1b2a1e", muted: "#56645a", primary: "#2f7d3c", primaryText: "#ffffff", accent: "#dfead9", heroBg: "#1b2a1e", heroText: "#f4f7f2" },
  "ocean": { id: "ocean", bg: "#f3f8fa", surface: "#ffffff", text: "#102a33", muted: "#4f6770", primary: "#0f7f99", primaryText: "#ffffff", accent: "#d9eef3", heroBg: "#d9eef3", heroText: "#102a33" },
  "plum": { id: "plum", bg: "#faf7fb", surface: "#ffffff", text: "#2a1d2f", muted: "#66586b", primary: "#8a3f9e", primaryText: "#ffffff", accent: "#efe3f3", heroBg: "#2a1d2f", heroText: "#faf7fb" },
  "slate-lime": { id: "slate-lime", bg: "#f5f6f7", surface: "#ffffff", text: "#16191d", muted: "#5a6068", primary: "#8bc34a", primaryText: "#16191d", accent: "#16191d", heroBg: "#16191d", heroText: "#ffffff" },
};

export const PALETTE_IDS = Object.keys(PALETTES) as [string, ...string[]];

export const FONT_PAIRS = {
  modern: { heading: `"Inter", "Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif`, body: `"Inter", "Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif`, headingWeight: 750 },
  classic: { heading: `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif`, body: `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`, headingWeight: 600 },
  geometric: { heading: `"Avenir Next", Avenir, "Century Gothic", "Segoe UI", system-ui, sans-serif`, body: `"Avenir Next", Avenir, "Segoe UI", system-ui, -apple-system, sans-serif`, headingWeight: 700 },
  humanist: { heading: `"Gill Sans", "Gill Sans MT", "Trebuchet MS", "Segoe UI", system-ui, sans-serif`, body: `system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`, headingWeight: 650 },
} as const;
export type FontPair = keyof typeof FONT_PAIRS;
export const FONT_PAIR_IDS = Object.keys(FONT_PAIRS) as [FontPair, ...FontPair[]];

export const LAYOUTS = ["split", "centered", "bold"] as const;
export type Layout = (typeof LAYOUTS)[number];

export interface IndustryProfile {
  key: string;
  label: string;
  match: RegExp;
  /** Wat de belangrijkste actie is voor een bezoeker. */
  ctaKind: "afspraak" | "reserveren" | "offerte" | "bellen" | "proefles" | "kennismaking";
  /** Volgorde van secties na de hero. */
  sections: SectionId[];
  palettes: string[];
  fonts: FontPair[];
  layouts: Layout[];
  /** Kernactiviteiten die letterlijk uit de branche volgen — alleen als richtlijn voor de AI. */
  coreActivities: string[];
  /** SVG-pad (24x24 viewBox) als branche-icoon. */
  icon: string;
  schemaType: string;
}

const ICONS = {
  scissors: "M6 7a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm0 16a3 3 0 1 1 0-6 3 3 0 0 1 0 6ZM8.1 5.6 20 17.5M8.1 18.4 20 6.5",
  car: "M3 13l2-5a3 3 0 0 1 2.8-2h8.4A3 3 0 0 1 19 8l2 5v5a1 1 0 0 1-1 1h-1a2 2 0 0 1-4 0H9a2 2 0 0 1-4 0H4a1 1 0 0 1-1-1v-5Zm2 0h14",
  wheel: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v5m0 8v5M3 12h5m8 0h5",
  dumbbell: "M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12",
  heart: "M12 21s-7-4.4-9.3-9A5.3 5.3 0 0 1 12 6a5.3 5.3 0 0 1 9.3 6c-2.3 4.6-9.3 9-9.3 9Z",
  sparkle: "M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2Z",
  fork: "M7 2v9a2 2 0 0 0 2 2v9M11 2v9M5 2v9M17 22V2c-2 1-3 4-3 7s1 4 3 4",
  wrench: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z",
  leaf: "M5 21c8 0 14-6 14-16-6 0-14 2-14 10v6Zm0 0c2-5 6-8 10-10",
  home: "M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1V11Z",
  bag: "M5 8h14l-1 13H6L5 8Zm4 0a3 3 0 0 1 6 0",
  droplet: "M12 2.5S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2.5 12 2.5Z",
  brush: "M18 2l4 4-9 9-4-4 9-9ZM9 11l4 4c-1 3-4 6-9 6 0-5 3-8 5-10Z",
  bolt: "M13 2 4 14h7l-1 8 9-12h-7l1-8Z",
  steering: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 7a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM3.5 10.5h6M14.5 10.5h6M12 14v7",
  store: "M3 9l2-5h14l2 5M4 9v11h16V9M9 20v-6h6v6",
};

export const PROFILES: IndustryProfile[] = [
  { key: "barber", label: "barbershop", match: /barb/i, ctaKind: "afspraak", sections: ["services", "usps", "reviews", "hours", "location"], palettes: ["black-gold", "graphite-amber", "navy-steel"], fonts: ["geometric", "modern"], layouts: ["bold", "split"], coreActivities: ["knippen", "baard trimmen", "scheren"], icon: ICONS.scissors, schemaType: "BarberShop" },
  { key: "kapper", label: "kapsalon", match: /kap(per|sal)|hair/i, ctaKind: "afspraak", sections: ["services", "about", "reviews", "hours", "location"], palettes: ["rose-cream", "sage-sand", "plum", "black-gold"], fonts: ["classic", "humanist"], layouts: ["split", "centered"], coreActivities: ["knippen", "föhnen", "kleuren"], icon: ICONS.scissors, schemaType: "HairSalon" },
  { key: "beauty", label: "schoonheidssalon", match: /schoonheid|beauty|huidverzorg|nagel|nail|wimper|brow/i, ctaKind: "afspraak", sections: ["services", "about", "reviews", "hours", "location"], palettes: ["rose-cream", "plum", "sage-sand"], fonts: ["classic", "geometric"], layouts: ["centered", "split"], coreActivities: ["behandelingen op afspraak"], icon: ICONS.sparkle, schemaType: "BeautySalon" },
  { key: "garage", label: "garage", match: /garage|auto(bedrijf|reparatie|service)?|apk|car/i, ctaKind: "afspraak", sections: ["services", "usps", "reviews", "hours", "location"], palettes: ["graphite-amber", "navy-steel", "slate-lime"], fonts: ["modern", "geometric"], layouts: ["split", "bold"], coreActivities: ["onderhoud", "reparatie"], icon: ICONS.car, schemaType: "AutoRepair" },
  { key: "rijschool", label: "rijschool", match: /rijschool|rijles|driving/i, ctaKind: "proefles", sections: ["services", "usps", "reviews", "location"], palettes: ["navy-steel", "ocean", "slate-lime"], fonts: ["modern", "geometric"], layouts: ["bold", "split"], coreActivities: ["rijlessen"], icon: ICONS.steering, schemaType: "DrivingSchool" },
  { key: "sport", label: "sportschool", match: /sport|fitness|gym|crossfit|yoga|pilates|boks/i, ctaKind: "proefles", sections: ["services", "usps", "reviews", "hours", "location"], palettes: ["slate-lime", "black-gold", "navy-steel"], fonts: ["geometric", "modern"], layouts: ["bold", "centered"], coreActivities: ["trainen"], icon: ICONS.dumbbell, schemaType: "ExerciseGym" },
  { key: "fysio", label: "praktijk", match: /fysio|therap|praktijk|osteo|chiro|massage/i, ctaKind: "afspraak", sections: ["services", "about", "usps", "hours", "location"], palettes: ["sage-sand", "ocean", "navy-steel"], fonts: ["humanist", "modern"], layouts: ["split", "centered"], coreActivities: ["behandeling op afspraak"], icon: ICONS.heart, schemaType: "MedicalBusiness" },
  { key: "horeca", label: "restaurant", match: /restaurant|café|cafe|bistro|eetcaf|lunchroom|brasserie|pizzer|snackbar|bar\b|horeca/i, ctaKind: "reserveren", sections: ["about", "hours", "reviews", "location"], palettes: ["terracotta", "forest", "black-gold"], fonts: ["classic", "humanist"], layouts: ["bold", "centered"], coreActivities: ["eten en drinken"], icon: ICONS.fork, schemaType: "Restaurant" },
  { key: "hovenier", label: "hoveniersbedrijf", match: /hovenier|tuin|groen/i, ctaKind: "offerte", sections: ["services", "usps", "reviews", "location"], palettes: ["forest", "sage-sand"], fonts: ["humanist", "modern"], layouts: ["split", "bold"], coreActivities: ["tuinwerk"], icon: ICONS.leaf, schemaType: "HomeAndConstructionBusiness" },
  { key: "schilder", label: "schildersbedrijf", match: /schilder|stukad|behang/i, ctaKind: "offerte", sections: ["services", "usps", "reviews", "location"], palettes: ["navy-steel", "terracotta", "graphite-amber"], fonts: ["modern", "humanist"], layouts: ["split", "centered"], coreActivities: ["schilderwerk"], icon: ICONS.brush, schemaType: "HousePainter" },
  { key: "loodgieter", label: "loodgietersbedrijf", match: /loodgiet|installat|cv-|sanitair/i, ctaKind: "bellen", sections: ["services", "usps", "reviews", "location"], palettes: ["ocean", "navy-steel", "graphite-amber"], fonts: ["modern", "geometric"], layouts: ["bold", "split"], coreActivities: ["loodgieterswerk"], icon: ICONS.wrench, schemaType: "Plumber" },
  { key: "elektricien", label: "elektrotechnisch bedrijf", match: /elektric|elektro|electric/i, ctaKind: "bellen", sections: ["services", "usps", "reviews", "location"], palettes: ["graphite-amber", "navy-steel", "slate-lime"], fonts: ["modern", "geometric"], layouts: ["bold", "split"], coreActivities: ["elektrawerk"], icon: ICONS.bolt, schemaType: "Electrician" },
  { key: "schoonmaak", label: "schoonmaakbedrijf", match: /schoonmaak|cleaning|glazenwas/i, ctaKind: "offerte", sections: ["services", "usps", "reviews", "location"], palettes: ["ocean", "sage-sand", "navy-steel"], fonts: ["modern", "humanist"], layouts: ["centered", "split"], coreActivities: ["schoonmaakwerk"], icon: ICONS.droplet, schemaType: "HomeAndConstructionBusiness" },
  { key: "makelaar", label: "makelaardij", match: /makela|vastgoed|real estate/i, ctaKind: "kennismaking", sections: ["services", "about", "reviews", "hours", "location"], palettes: ["navy-steel", "black-gold", "forest"], fonts: ["classic", "modern"], layouts: ["split", "centered"], coreActivities: ["begeleiding bij aan- en verkoop van woningen"], icon: ICONS.home, schemaType: "RealEstateAgent" },
  { key: "winkel", label: "winkel", match: /winkel|shop|store|boutique|bakker|slager|bloem/i, ctaKind: "bellen", sections: ["about", "hours", "reviews", "location"], palettes: ["terracotta", "forest", "plum", "ocean"], fonts: ["humanist", "classic"], layouts: ["centered", "split"], coreActivities: ["verkoop in de winkel"], icon: ICONS.store, schemaType: "Store" },
];

export const DEFAULT_PROFILE: IndustryProfile = {
  key: "default", label: "bedrijf", match: /.*/, ctaKind: "bellen",
  sections: ["services", "usps", "reviews", "hours", "location"],
  palettes: ["navy-steel", "graphite-amber", "sage-sand", "ocean"], fonts: ["modern", "humanist"], layouts: ["split", "centered"],
  coreActivities: [], icon: ICONS.store, schemaType: "LocalBusiness",
};

export function profileFor(category: string | null | undefined): IndustryProfile {
  if (!category) return DEFAULT_PROFILE;
  return PROFILES.find((p) => p.match.test(category)) ?? DEFAULT_PROFILE;
}

export const CTA_LABELS: Record<IndustryProfile["ctaKind"], string> = {
  afspraak: "Maak een afspraak",
  reserveren: "Reserveer een tafel",
  offerte: "Vraag een offerte aan",
  bellen: "Bel direct",
  proefles: "Plan een proefles",
  kennismaking: "Plan een kennismaking",
};

/** Kleine deterministische hash, zodat elk bedrijf een vaste maar andere variant krijgt. */
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
