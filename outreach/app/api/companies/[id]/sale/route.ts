import { NextResponse } from "next/server";
import { z } from "zod";
import { withErrors } from "@/lib/errors";
import { readJson, type IdContext } from "@/lib/http";
import { markSold } from "@/lib/services/tracking/tracking.service";

const schema = z.object({
  amount_cents: z.coerce.number().int().min(0).max(10_000_000).optional(),
  maintenance: z
    .object({ amount_cents: z.coerce.number().int().min(1).max(1_000_000), interval: z.enum(["month", "year"]) })
    .nullable()
    .optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

/** POST /api/companies/:id/sale — verkoop registreren (status SOLD + omzet). */
export const POST = withErrors<IdContext>(async (req, { params }) => {
  const input = schema.parse(await readJson(req));
  const company = await markSold((await params).id, {
    amountCents: input.amount_cents,
    maintenance: input.maintenance ? { amountCents: input.maintenance.amount_cents, interval: input.maintenance.interval } : null,
    notes: input.notes ?? null,
  });
  return NextResponse.json({ company });
});
