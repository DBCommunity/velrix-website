import { NextResponse } from "next/server";
import { z } from "zod";
import { withErrors } from "@/lib/errors";
import { readJson } from "@/lib/http";
import { createDraft } from "@/lib/services/email/outreach.service";

const schema = z.object({ companyId: z.string().uuid() });

/** POST /api/outreach/draft { companyId } — stelt (opnieuw) het persoonlijke e-mailconcept op. */
export const POST = withErrors(async (req) => {
  const { companyId } = schema.parse(await readJson(req));
  return NextResponse.json({ outreach: await createDraft(companyId) }, { status: 201 });
});
