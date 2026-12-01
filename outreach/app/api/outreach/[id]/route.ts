import { NextResponse } from "next/server";
import { z } from "zod";
import { withErrors } from "@/lib/errors";
import { readJson, type IdContext } from "@/lib/http";
import { updateDraft } from "@/lib/services/email/outreach.service";

const schema = z.object({
  subject: z.string().trim().min(3).max(150),
  body: z.string().trim().min(50).max(5000),
});

/** PATCH /api/outreach/:id { subject, body } — concept bewerken. */
export const PATCH = withErrors<IdContext>(async (req, { params }) => {
  const input = schema.parse(await readJson(req));
  return NextResponse.json({ outreach: await updateDraft((await params).id, input) });
});
