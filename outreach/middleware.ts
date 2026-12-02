import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

/** Paden die zonder login bereikbaar moeten zijn. */
const PUBLIC_PATHS = ["/login", "/api/auth/login", "/api/health", "/demo", "/u", "/r", "/o", "/api/unsubscribe", "/api/webhooks"];

/** Host van een eigen preview-domein (bijv. demo.jouwdomein.nl), uit PREVIEW_BASE_URL. */
function previewHost(): string | null {
  try {
    return process.env.PREVIEW_BASE_URL ? new URL(process.env.PREVIEW_BASE_URL).host : null;
  } catch {
    return null;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Op het preview-domein is alleen /<slug> bereikbaar (geen dashboard of API).
  const host = previewHost();
  if (host && req.headers.get("host") === host) {
    const slug = pathname.replace(/^\/+|\/+$/g, "");
    const url = req.nextUrl.clone();
    url.pathname = /^[a-z0-9-]{3,90}$/.test(slug) ? `/demo/${slug}` : "/demo/-";
    return NextResponse.rewrite(url);
  }

  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }
  const ok = await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (ok) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Niet ingelogd", code: "unauthorized" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : "";
  return NextResponse.redirect(url);
}

export const config = {
  // Alles behalve statische bestanden.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt).*)"],
};
