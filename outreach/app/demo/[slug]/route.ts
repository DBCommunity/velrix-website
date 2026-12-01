import { getPublishedBySlug } from "@/database/repositories/websites";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

/**
 * Publieke preview van een gegenereerde website: /demo/<slug>
 * (of <PREVIEW_BASE_URL>/<slug> via de middleware). Alleen websites die de
 * kwaliteitscontrole doorstaan zijn (status "published") zijn bereikbaar.
 */
const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
};

const NOT_FOUND = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Niet gevonden</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;color:#334}</style></head><body><p>Deze voorbeeldwebsite bestaat niet (meer).</p></body></html>`;

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  try {
    const site = await getPublishedBySlug(slug);
    if (!site?.html) {
      return new Response(NOT_FOUND, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", ...SECURITY_HEADERS } });
    }
    return new Response(site.html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, max-age=60, s-maxage=300",
        ...SECURITY_HEADERS,
      },
    });
  } catch (err) {
    logger.error("Preview laden mislukt", { slug, err });
    return new Response("Tijdelijk niet beschikbaar", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
