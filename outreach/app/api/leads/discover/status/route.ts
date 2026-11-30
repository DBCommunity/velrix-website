import { NextResponse } from "next/server";
import { getRunProgress, listRunErrors } from "@/database/repositories/discovery";
import { withErrors } from "@/lib/errors";

export const dynamic = "force-dynamic";

/** GET /api/leads/discover/status?runId=… — voortgang van een (of de laatste) zoekactie. */
export const GET = withErrors(async (req) => {
  const runId = new URL(req.url).searchParams.get("runId");
  const run = await getRunProgress(runId);
  const errors = run ? await listRunErrors(run.id) : [];
  return NextResponse.json({ run, errors });
});
