import { NextResponse } from "next/server";
import { z } from "zod";
import { withErrors } from "@/lib/errors";
import { readJson, type IdContext } from "@/lib/http";
import { markReplied } from "@/lib/services/tracking/tracking.service";

const schema = z.object({
  outcome: z.enum(["replied", "interested", "not_interested"]),
  note: z.string().trim().max(1000).optional().nullable(),
  optOut: z.boolean().optional(),
});

/** POST /api/outreach/:id/reply — reactie van het bedrijf vastleggen. */
export const POST = withErrors<IdContext>(async (req, { params }) => {
  const input = schema.parse(await readJson(req));
  await markReplied((await params).id, input);
  return NextResponse.json({ ok: true });
});
