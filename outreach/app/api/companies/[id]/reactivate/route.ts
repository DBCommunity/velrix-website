import { NextResponse } from "next/server";
import { z } from "zod";
import { withErrors } from "@/lib/errors";
import { readJson, type IdContext } from "@/lib/http";
import { reactivateCompany } from "@/lib/services/email/outreach.service";

const schema = z.object({ reason: z.string().trim().min(5).max(500) });

/** POST /api/companies/:id/reactivate { reason } — expliciet toestaan dat er opnieuw een eerste mail komt. */
export const POST = withErrors<IdContext>(async (req, { params }) => {
  const { reason } = schema.parse(await readJson(req));
  await reactivateCompany((await params).id, reason);
  return NextResponse.json({ ok: true });
});
