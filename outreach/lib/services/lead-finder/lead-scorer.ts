/**
 * Lead Score (0-100): hoe commercieel interessant is dit bedrijf als klant
 * voor een nieuwe website? Elke regel levert punten + een leesbare reden op.
 */
import type { WebsiteStatus } from "@/lib/statuses";
import type { ContactClassification } from "../compliance/contact-classifier";
import { analyzeEmail } from "../compliance/contact-classifier";

export interface ScoreReason {
  points: number;
  reason: string;
}

export interface LeadScoreInput {
  businessName: string;
  websiteStatus: WebsiteStatus;
  websiteQualityScore: number | null;
  email: string | null;
  classification: ContactClassification;
  reviewCount: number | null;
  rating: number | null;
  category: string | null;
  phone: string | null;
  address: string | null;
  openingHours: Record<string, string> | null;
  businessStatus: string | null;
  distanceKm: number | null;
  radiusKm: number;
  city: string | null;
  doNotContact: boolean;
  previouslyContacted: boolean;
}

export interface LeadScore {
  score: number;
  reasons: ScoreReason[];
}

export const LEAD_SCORE_RULES = {
  noWebsite: 40,
  socialOnly: 35,
  brokenWebsite: 35,
  veryPoorWebsite: 30, // kwaliteit < 25
  poorWebsite: 22, // 25-49
  mediocreWebsite: 10, // 50-69
  goodWebsitePenalty: -50,
  genericEmail: 15,
  otherEmail: 5,
  reviews100: 12,
  reviews25: 8,
  reviews5: 4,
  goodRating: 5,
  commercialCategory: 10,
  local: 5,
  phone: 10,
  completeProfile: 5,
  closedPenalty: -30,
  noContactPenalty: -15,
  previouslyContactedPenalty: -40,
} as const;

const R = LEAD_SCORE_RULES;

export function calculateLeadScore(i: LeadScoreInput): LeadScore {
  if (i.doNotContact) {
    return { score: 0, reasons: [{ points: 0, reason: "Afgemeld (opt-out) — niet benaderen" }] };
  }
  const reasons: ScoreReason[] = [];
  const add = (points: number, reason: string) => reasons.push({ points, reason });
  const q = i.websiteQualityScore;

  switch (i.websiteStatus) {
    case "none":
      add(R.noWebsite, "Geen website");
      break;
    case "social_only":
      add(R.socialOnly, "Alleen social media, geen eigen website");
      break;
    case "broken":
      add(R.brokenWebsite, "Website werkt niet");
      break;
    case "outdated":
      if (q !== null && q < 25) add(R.veryPoorWebsite, `Zeer slechte website (${q}/100)`);
      else if (q !== null && q < 50) add(R.poorWebsite, `Slechte/verouderde website (${q}/100)`);
      else add(R.mediocreWebsite, `Matige website (${q ?? "?"}/100)`);
      break;
    case "professional":
      add(R.goodWebsitePenalty, `Heeft al een goede website (${q ?? "?"}/100)`);
      break;
    default:
      add(0, "Website nog niet gecontroleerd");
  }

  if (i.email) {
    const kind = analyzeEmail(i.email, i.businessName).kind;
    if (kind !== "personal") add(R.genericEmail, "Publiek zakelijk e-mailadres beschikbaar");
    else add(R.otherEmail, "E-mailadres gevonden (mogelijk persoonlijk — controle nodig)");
  }

  const reviews = i.reviewCount ?? 0;
  if (reviews >= 100) add(R.reviews100, `${reviews} Google-reviews`);
  else if (reviews >= 25) add(R.reviews25, `${reviews} Google-reviews`);
  else if (reviews >= 5) add(R.reviews5, `${reviews} Google-reviews`);

  if (i.rating !== null && i.rating >= 4 && reviews >= 5) add(R.goodRating, `Goede beoordeling (${i.rating}★)`);
  if (i.category) add(R.commercialCategory, `Duidelijke commerciële dienstverlening (${i.category})`);

  if (i.distanceKm !== null && i.distanceKm <= i.radiusKm) add(R.local, `Lokaal bedrijf (${i.distanceKm.toFixed(1)} km)`);
  else if (i.distanceKm === null && i.city) add(R.local, `Lokaal bedrijf (${i.city})`);

  if (i.phone) add(R.phone, "Zakelijk telefoonnummer beschikbaar");
  if (i.address && i.openingHours && Object.keys(i.openingHours).length) add(R.completeProfile, "Adres en openingstijden bekend");

  if (i.businessStatus && i.businessStatus !== "OPERATIONAL") add(R.closedPenalty, "Bedrijf lijkt (tijdelijk) gesloten");
  if (!i.phone && !i.email) add(R.noContactPenalty, "Geen betrouwbare contactinformatie");
  if (i.previouslyContacted) add(R.previouslyContactedPenalty, "Al eerder benaderd");

  const total = reasons.reduce((s, r) => s + r.points, 0);
  return { score: Math.max(0, Math.min(100, total)), reasons };
}
