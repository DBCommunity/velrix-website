import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { unsubscribeByToken } from "@/lib/services/email/outreach.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/unsubscribe/:token — PUBLIEK.
 * - Vanaf de afmeldpagina (formulier) → doorsturen naar de bevestiging.
 * - "One-click" vanuit het mailprogramma (RFC 8058, List-Unsubscribe-Post) → 200.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  try {
    const result = await unsubscribeByToken(token);
    const fromForm = (req.headers.get("content-type") ?? "").includes("form") && !(await req.clone().text()).includes("List-Unsubscribe=One-Click");
    if (fromForm) {
      return NextResponse.redirect(new URL(`/u/${token}?${result ? "done=1" : "invalid=1"}`, req.url), 303);
    }
    return result ? new NextResponse("Afgemeld", { status: 200 }) : new NextResponse("Onbekende link", { status: 404 });
  } catch (err) {
    logger.error("Afmelden mislukt", { err });
    return new NextResponse("Afmelden is tijdelijk niet gelukt. Probeer het later opnieuw of antwoord op de e-mail.", { status: 503 });
  }
}
