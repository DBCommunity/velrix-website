import { NextResponse } from "next/server";
import { withErrors } from "@/lib/errors";
import type { IdContext } from "@/lib/http";
import { checkCompanyWebsite } from "@/lib/services/lead-finder/lead-finder.service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** POST /api/leads/:id/check-website — website (opnieuw) controleren en lead herscoren. */
export const POST = withErrors<IdContext>(async (_req, { params }) => {
  const company = await checkCompanyWebsite((await params).id);
  return NextResponse.json({ company });
});
