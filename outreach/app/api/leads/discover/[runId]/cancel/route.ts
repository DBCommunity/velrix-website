import { NextResponse } from "next/server";
import { withErrors } from "@/lib/errors";
import { cancelRun } from "@/lib/services/lead-finder/lead-finder.service";

export const POST = withErrors<{ params: Promise<{ runId: string }> }>(async (_req, { params }) => {
  return NextResponse.json({ run: await cancelRun((await params).runId) });
});
