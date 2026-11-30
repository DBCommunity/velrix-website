import { NextResponse } from "next/server";
import { getSettings } from "@/database/repositories/settings";
import { withErrors } from "@/lib/errors";
import { isDemoMode } from "@/lib/services/demo";
import { planSearch } from "@/lib/services/lead-finder/cost";

export const dynamic = "force-dynamic";

/** GET /api/leads/discover/estimate?location=&category=&max_results= — verwachte API-kosten. */
export const GET = withErrors(async (req) => {
  const sp = new URL(req.url).searchParams;
  const s = await getSettings();
  const location = sp.get("location") ?? s.location;
  const categories = sp.get("category") ? 1 : s.categories.length;
  const maxResults = Math.min(Number(sp.get("max_results") ?? s.max_leads_per_search) || 1, s.max_leads_per_search);
  const plan = planSearch({
    categories,
    maxResults,
    pricePer1000Usd: Number(s.places_cost_per_1000_usd),
    needsGeocode: !(location === s.location && s.latitude !== null && s.longitude !== null),
  });
  return NextResponse.json({ plan, demo: isDemoMode(), maxWebsiteChecks: Math.min(maxResults, s.max_website_checks_per_run) });
});
