import { NextResponse } from "next/server";
import {
  deleteCompany,
  getCompanyDetail,
  updateCompany,
} from "@/database/repositories/companies";
import { NotFoundError, withErrors } from "@/lib/errors";
import { readJson, type IdContext } from "@/lib/http";
import { rescoreCompany } from "@/lib/services/lead-finder/lead-finder.service";
import { companyUpdateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export const GET = withErrors<IdContext>(async (_req, { params }) => {
  const detail = await getCompanyDetail((await params).id);
  if (!detail) throw new NotFoundError("Bedrijf");
  return NextResponse.json(detail);
});

export const PATCH = withErrors<IdContext>(async (req, { params }) => {
  const input = companyUpdateSchema.parse(await readJson(req));
  const { id } = await params;
  await updateCompany(id, input);
  const company = await rescoreCompany(id);
  return NextResponse.json({ company });
});

export const DELETE = withErrors<IdContext>(async (_req, { params }) => {
  const ok = await deleteCompany((await params).id);
  if (!ok) throw new NotFoundError("Bedrijf");
  return NextResponse.json({ ok: true });
});
