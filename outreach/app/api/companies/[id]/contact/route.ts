import { NextResponse } from "next/server";
import { clearDoNotContact, getCompanyOrThrow } from "@/database/repositories/companies";
import { addOptOut } from "@/database/repositories/optOuts";
import { AppError, withErrors } from "@/lib/errors";
import { readJson, type IdContext } from "@/lib/http";
import { z } from "zod";
import { rescoreCompany } from "@/lib/services/lead-finder/lead-finder.service";

const schema = z.object({
  action: z.enum(["opt_out", "allow"]),
  reason: z.string().trim().max(500).optional(),
});

/**
 * POST /api/companies/:id/contact
 *  { action: "opt_out" } → e-mailadres op afmeldlijst + niet meer benaderen
 *  { action: "allow" }   → markering opheffen (alleen als niet op afmeldlijst)
 */
export const POST = withErrors<IdContext>(async (req, { params }) => {
  const { id } = await params;
  const { action, reason } = schema.parse(await readJson(req));
  if (action === "allow") {
    await clearDoNotContact(id);
    return NextResponse.json({ company: await rescoreCompany(id) });
  }
  const company = await getCompanyOrThrow(id);
  if (!company.email) {
    throw new AppError("Dit bedrijf heeft geen e-mailadres om af te melden.", 422);
  }
  await addOptOut({ email: company.email, company_id: id, reason: reason ?? "Handmatig afgemeld", source: "manual" });
  return NextResponse.json({ company: await getCompanyOrThrow(id) });
});
