import { NextResponse } from "next/server";
import { withErrors } from "@/lib/errors";
import { processNextBatch } from "@/lib/services/lead-finder/lead-finder.service";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** POST /api/leads/discover/:runId/step — verwerkt de volgende batch (max. 10 bedrijven). */
export const POST = withErrors<{ params: Promise<{ runId: string }> }>(async (_req, { params }) => {
  const run = await processNextBatch((await params).runId);
  return NextResponse.json({ run });
});
