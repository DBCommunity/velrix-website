import { NextResponse } from "next/server";
import { addOptOut, listOptOuts } from "@/database/repositories/optOuts";
import { withErrors } from "@/lib/errors";
import { readJson } from "@/lib/http";
import { optOutSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export const GET = withErrors(async () => NextResponse.json({ optOuts: await listOptOuts() }));

export const POST = withErrors(async (req) => {
  const input = optOutSchema.parse(await readJson(req));
  return NextResponse.json({ optOut: await addOptOut(input) }, { status: 201 });
});
