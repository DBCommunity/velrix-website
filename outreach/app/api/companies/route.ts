import { NextResponse } from "next/server";
import { createCompany, listCompanies } from "@/database/repositories/companies";
import { withErrors } from "@/lib/errors";
import { readJson } from "@/lib/http";
import { companyInputSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** GET /api/companies?status=&category=&search=&sort=score|newest|name&limit=&offset= */
export const GET = withErrors(async (req) => {
  const sp = new URL(req.url).searchParams;
  const result = await listCompanies({
    status: sp.get("status") ?? undefined,
    category: sp.get("category") ?? undefined,
    search: sp.get("search") ?? undefined,
    sort: (sp.get("sort") as "score" | "newest" | "name") ?? undefined,
    includeSkipped: sp.get("includeSkipped") === "true",
    limit: sp.get("limit") ? Number(sp.get("limit")) : undefined,
    offset: sp.get("offset") ? Number(sp.get("offset")) : undefined,
  });
  return NextResponse.json(result);
});

/** POST /api/companies — handmatig een bedrijf toevoegen. */
export const POST = withErrors(async (req) => {
  const input = companyInputSchema.parse(await readJson(req));
  const { company, duplicate } = await createCompany(input);
  return NextResponse.json({ company, duplicate }, { status: duplicate ? 200 : 201 });
});
