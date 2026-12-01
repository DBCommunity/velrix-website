import { NextResponse } from "next/server";
import { z } from "zod";
import { withErrors } from "@/lib/errors";
import { readJson, type IdContext } from "@/lib/http";
import { sendOutreach } from "@/lib/services/email/outreach.service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  confirmReview: z.boolean().optional(),
  reviewNote: z.string().trim().max(500).optional(),
});

/** POST /api/outreach/:id/send — "Approve & Send": alle controles, dan versturen. */
export const POST = withErrors<IdContext>(async (req, { params }) => {
  const opts = schema.parse(await readJson(req));
  const outreach = await sendOutreach((await params).id, opts);
  const { html: _html, ...rest } = outreach;
  return NextResponse.json({ outreach: rest });
});
