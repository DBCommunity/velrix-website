import { NextResponse } from "next/server";
import { changeStatus } from "@/database/repositories/companies";
import { withErrors } from "@/lib/errors";
import { readJson, type IdContext } from "@/lib/http";
import { statusChangeSchema } from "@/lib/validation";

/** POST /api/companies/:id/status  { status, reason? } */
export const POST = withErrors<IdContext>(async (req, { params }) => {
  const { status, reason } = statusChangeSchema.parse(await readJson(req));
  const company = await changeStatus((await params).id, status, reason);
  return NextResponse.json({ company });
});
