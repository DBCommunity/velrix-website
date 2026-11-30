import { NextResponse } from "next/server";
import { withErrors } from "@/lib/errors";
import { readJson } from "@/lib/http";
import { startDiscovery } from "@/lib/services/lead-finder/lead-finder.service";
import { discoverSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * POST /api/leads/discover  { location, radius_km, category?, max_results }
 * Zoekt bedrijven (Google Places of DEMO), slaat kandidaten op en geeft de run terug.
 * De verwerking (website-check/score/opslaan) gebeurt daarna via .../step.
 */
export const POST = withErrors(async (req) => {
  const input = discoverSchema.parse(await readJson(req));
  const run = await startDiscovery(input);
  return NextResponse.json({ run }, { status: 201 });
});
