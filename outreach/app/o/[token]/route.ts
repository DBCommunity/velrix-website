import { logger } from "@/lib/logger";
import { recordOpen } from "@/lib/services/tracking/tracking.service";

export const dynamic = "force-dynamic";

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** PUBLIEK: optionele open-pixel (alleen in mails als open-tracking aan staat). */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token.replace(/\.gif$/, "");
  try {
    await recordOpen(token, { userAgent: req.headers.get("user-agent"), method: req.method });
  } catch (err) {
    logger.error("Open registreren mislukt", { err });
  }
  return new Response(GIF, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0" } });
}
