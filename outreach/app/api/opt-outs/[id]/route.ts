import { NextResponse } from "next/server";
import { deleteOptOut } from "@/database/repositories/optOuts";
import { NotFoundError, withErrors } from "@/lib/errors";
import type { IdContext } from "@/lib/http";

export const DELETE = withErrors<IdContext>(async (_req, { params }) => {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !(await deleteOptOut(id))) throw new NotFoundError("Opt-out");
  return NextResponse.json({ ok: true });
});
