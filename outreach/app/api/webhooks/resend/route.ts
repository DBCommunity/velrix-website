import { NextResponse } from "next/server";
import { optionalEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { handleResendEvent, verifySvixSignature, type ResendEvent } from "@/lib/services/tracking/tracking.service";

export const dynamic = "force-dynamic";

/**
 * PUBLIEK: Resend-webhook (aflevering, bounces, klachten, opens/kliks).
 * Alleen verzoeken met een geldige Svix-handtekening (RESEND_WEBHOOK_SECRET) worden verwerkt.
 */
export async function POST(req: Request) {
  const secret = optionalEnv("RESEND_WEBHOOK_SECRET");
  if (!secret) {
    logger.warn("Resend-webhook ontvangen maar RESEND_WEBHOOK_SECRET is niet ingesteld");
    return NextResponse.json({ error: "Webhook niet geconfigureerd" }, { status: 503 });
  }
  const body = await req.text();
  const id = req.headers.get("svix-id");
  const ok = verifySvixSignature({
    secret,
    id,
    timestamp: req.headers.get("svix-timestamp"),
    signature: req.headers.get("svix-signature"),
    body,
  });
  if (!ok) return NextResponse.json({ error: "Ongeldige handtekening" }, { status: 401 });

  let event: ResendEvent;
  try {
    event = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON" }, { status: 400 });
  }
  try {
    const result = await handleResendEvent(event, id!);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    logger.error("Resend-webhook verwerken mislukt", { err, type: event.type });
    // 500 → Resend probeert het later opnieuw (verwerking is idempotent).
    return NextResponse.json({ error: "Verwerken mislukt" }, { status: 500 });
  }
}
