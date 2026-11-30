import { NextResponse } from "next/server";
import { approveCompany } from "@/database/repositories/companies";
import { withErrors } from "@/lib/errors";
import type { IdContext } from "@/lib/http";

/** POST /api/companies/:id/approve — lead goedkeuren voor websitegeneratie. */
export const POST = withErrors<IdContext>(async (_req, { params }) => {
  const company = await approveCompany((await params).id);
  return NextResponse.json({ company });
});
