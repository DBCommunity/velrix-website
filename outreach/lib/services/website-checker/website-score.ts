/**
 * Transparante websitekwaliteitsscore (0-100), volledig gebaseerd op
 * daadwerkelijk uitgevoerde checks. Elke check levert vaste punten op; de
 * som van alle checks is precies 100. Daarna volgen eventuele aftrekposten
 * voor aantoonbaar verouderde/kapotte zaken.
 */
export interface CheckItem {
  id: string;
  label: string;
  points: number; // maximaal te behalen
  earned: number; // daadwerkelijk behaald
  passed: boolean;
  detail?: string;
}

export interface Penalty {
  id: string;
  label: string;
  points: number; // negatief
}

export const CHECK_WEIGHTS = {
  https: 10,
  viewport: 12,
  responsive: 6,
  title: 5,
  meta_description: 5,
  h1: 3,
  contact: 10,
  cta: 8,
  opening_hours: 5,
  services: 5,
  pages: 7,
  performance: 8,
  modern_tech: 8,
  seo_extras: 4,
  no_tech_errors: 4,
} as const;

export const TOTAL_CHECK_POINTS = Object.values(CHECK_WEIGHTS).reduce((a, b) => a + b, 0); // 100

/** Vanaf deze score geldt een site als "normale professionele website" → niet benaderen. */
export const PROFESSIONAL_THRESHOLD = 70;

export function computeWebsiteScore(checks: CheckItem[], penalties: Penalty[], cap?: number): number {
  const earned = checks.reduce((sum, c) => sum + c.earned, 0);
  const pen = penalties.reduce((sum, p) => sum + p.points, 0);
  const score = Math.round(Math.max(0, Math.min(100, earned + pen)));
  return cap !== undefined ? Math.min(score, cap) : score;
}

export interface ScoreBand {
  min: number;
  label: string;
  color: string;
}

export const SCORE_BANDS: ScoreBand[] = [
  { min: 90, label: "Uitstekende website", color: "text-emerald-700" },
  { min: 75, label: "Goede website", color: "text-emerald-600" },
  { min: 50, label: "Matige website", color: "text-amber-700" },
  { min: 25, label: "Slechte/verouderde website", color: "text-orange-700" },
  { min: 0, label: "Geen of vrijwel geen website", color: "text-rose-700" },
];

export function scoreBand(score: number | null): ScoreBand | null {
  if (score === null || score === undefined) return null;
  return SCORE_BANDS.find((b) => score >= b.min) ?? SCORE_BANDS[SCORE_BANDS.length - 1];
}
