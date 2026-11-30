import { NextResponse } from "next/server";
import { z } from "zod";
import { withErrors } from "@/lib/errors";
import { checkWebsitesBatch } from "@/lib/services/lead-finder/lead-finder.service";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const schema = z.object({
  ids: z.array(z.string().uuid()).max(500).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

/**
 * POST /api/leads/check-websites  { ids?, limit? }
 * Controleert websites van bestaande leads (standaard: nog niet gecontroleerd),
 * max. MAX_WEBSITE_CHECKS_PER_RUN, 10 tegelijk; één fout stopt de rest niet.
 */
export const POST = withErrors(async (req) => {
  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    /* lege body is prima */
  }
  const result = await checkWebsitesBatch(schema.parse(body ?? {}));
  return NextResponse.json(result);
});
