import { NextResponse } from "next/server";
import { AppError, withErrors } from "@/lib/errors";
import { getReadiness } from "@/lib/services/email/outreach.service";

export const dynamic = "force-dynamic";

/** GET /api/outreach/readiness?companyId= — de verzendcontroles voor een lead. */
export const GET = withErrors(async (req) => {
  const companyId = new URL(req.url).searchParams.get("companyId");
  if (!companyId || !/^[0-9a-f-]{36}$/i.test(companyId)) throw new AppError("companyId ontbreekt", 422);
  const { checks } = await getReadiness(companyId);
  return NextResponse.json({ checks });
});
