import { withErrors } from "@/lib/errors";
import type { IdContext } from "@/lib/http";
import { exportWebsiteHtml } from "@/lib/services/website-generator/website-generator.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/websites/:id/export — downloadt de website als één zelfstandig HTML-bestand
 * (zonder voorbeeldbalk en zonder noindex), klaar om afzonderlijk te publiceren.
 */
export const GET = withErrors<IdContext>(async (_req, { params }) => {
  const { filename, html } = await exportWebsiteHtml((await params).id);
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename.replace(/[^a-z0-9.-]/gi, "")}"`,
    },
  });
});
