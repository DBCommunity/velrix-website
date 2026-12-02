import { NextResponse } from "next/server";
import { appBaseUrl } from "@/lib/env";
import { logger } from "@/lib/logger";
import { recordClick } from "@/lib/services/tracking/tracking.service";

export const dynamic = "force-dynamic";

/** PUBLIEK: kliktracking-redirect uit de verkoopmail → voorbeeldwebsite. */
async function handle(req: Request, token: string) {
  try {
    const dest = await recordClick(token, { userAgent: req.headers.get("user-agent"), method: req.method });
    return NextResponse.redirect(dest ?? appBaseUrl(), { status: 302, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  } catch (err) {
    logger.error("Klik registreren mislukt", { err });
    // Ook bij een fout de bezoeker nooit laten hangen.
    return NextResponse.redirect(appBaseUrl(), 302);
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  return handle(req, (await params).token);
}
export async function HEAD(req: Request, { params }: { params: Promise<{ token: string }> }) {
  return handle(req, (await params).token);
}
