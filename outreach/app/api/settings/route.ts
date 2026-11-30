import { NextResponse } from "next/server";
import { getSettings, updateSettings } from "@/database/repositories/settings";
import { withErrors } from "@/lib/errors";
import { readJson } from "@/lib/http";
import { settingsSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export const GET = withErrors(async () => NextResponse.json({ settings: await getSettings() }));

export const PUT = withErrors(async (req) => {
  const input = settingsSchema.parse(await readJson(req));
  return NextResponse.json({ settings: await updateSettings(input) });
});
