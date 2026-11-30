import http from "node:http";
import type { AddressInfo } from "node:net";
import {
  FIXTURE_CONTACT_PAGE,
  FIXTURE_GOOD_SITE,
  FIXTURE_MEDIOCRE_SITE,
  FIXTURE_PARKED_SITE,
  FIXTURE_POOR_SITE,
} from "@/lib/services/lead-finder/demo-data";

/** Echte lokale HTTP-server met testwebsites, zodat de checker echt over het netwerk gaat. */
export async function startFixtureServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const path = req.url ?? "/";
    const send = (status: number, body: string, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", ...headers });
      res.end(body);
    };
    if (path === "/good") return send(200, FIXTURE_GOOD_SITE.replaceAll("good.demo.example.com", "good-site.nl"));
    if (path === "/poor") return send(200, FIXTURE_POOR_SITE.replace("jan.voorbeeld@poor.demo.example.com", "jan.jansen@poor-site.nl"));
    if (path === "/parked") return send(200, FIXTURE_PARKED_SITE);
    if (path === "/mediocre") return send(200, FIXTURE_MEDIOCRE_SITE.replace('href="/contact"', 'href="/mediocre-contact"'));
    if (path === "/mediocre-contact") return send(200, FIXTURE_CONTACT_PAGE.replaceAll("mediocre.demo.example.com", "schilders-kleur.nl"));
    if (path === "/error") return send(500, "Internal Server Error");
    if (path === "/notfound") return send(404, "Not found");
    if (path === "/redirect") return send(301, "", { Location: "/good" });
    if (path === "/loop") return send(302, "", { Location: "/loop" });
    if (path === "/slow") {
      setTimeout(() => send(200, FIXTURE_GOOD_SITE), 3000);
      return;
    }
    send(404, "Not found");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
