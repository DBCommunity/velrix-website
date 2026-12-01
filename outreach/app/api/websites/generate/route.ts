import { NextResponse } from "next/server";
import { z } from "zod";
import { withErrors } from "@/lib/errors";
import { readJson } from "@/lib/http";
import { generateWebsite } from "@/lib/services/website-generator/website-generator.service";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const schema = z.object({ companyId: z.string().uuid() });

/**
 * POST /api/websites/generate { companyId }
 * Genereert (of vernieuwt) de website, draait QA met max. 3 reparaties en
 * publiceert de preview alleen als alles slaagt.
 */
export const POST = withErrors(async (req) => {
  const { companyId } = schema.parse(await readJson(req));
  const result = await generateWebsite(companyId);
  const { html: _html, content: _content, ...website } = result.website;
  return NextResponse.json({ ...result, website });
});
