/**
 * DEMO-dataset — UITSLUITEND gebruikt als DEMO_MODE=true.
 * Alle namen beginnen met "[DEMO]", alle websites/e-mails gebruiken het
 * gereserveerde domein example.com (kan nooit mail ontvangen) en de
 * telefoonnummers zijn duidelijk fictief (0000-reeks).
 */
import { isDemoMode } from "../demo";
import { PageFetchError, type FetchedPage, type PageFetcher } from "../website-checker/safe-fetch";
import type { GeoPoint, PlacesClient, RawPlace, TextSearchParams, TextSearchResult } from "./types";

/** Benadering van het centrum van Weesp (alleen voor demo-modus). */
export const DEMO_CENTER: GeoPoint = { latitude: 52.3077, longitude: 5.0417 };

// --------------------------------------------------------------------------
// HTML-fixtures (ook gebruikt in de tests)
// --------------------------------------------------------------------------
export const FIXTURE_GOOD_SITE = `<!doctype html>
<html lang="nl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Autobedrijf Voorbeeld — APK, onderhoud en reparatie</title>
<meta name="description" content="Erkend autobedrijf voor APK, onderhoud, banden en reparaties. Snel geholpen, eerlijke prijzen en een vervangende auto.">
<link rel="canonical" href="https://good.demo.example.com/"><meta property="og:title" content="Autobedrijf Voorbeeld">
<style>.grid{display:grid}@media (max-width: 768px){.grid{display:block}}</style>
</head><body>
<header><nav><a href="/">Home</a><a href="/diensten">Diensten</a><a href="/apk">APK</a><a href="/tarieven">Tarieven</a><a href="/over-ons">Over ons</a><a href="/contact">Contact</a></nav></header>
<main><h1>Uw auto in vertrouwde handen</h1>
<p>Al meer dan twintig jaar uw garage voor onderhoud en reparatie.</p>
<a class="btn" href="/afspraak">Maak een afspraak</a>
<section><h2>Onze diensten</h2><ul><li>APK-keuring</li><li>Onderhoud</li><li>Banden</li><li>Airco-service</li><li>Schadeherstel</li><li>Diagnose</li></ul></section>
<section><h2>Openingstijden</h2><p>Maandag t/m vrijdag 08:00 - 17:30, zaterdag 09:00 - 13:00</p></section>
</main>
<footer><p>Bel ons: <a href="tel:+31200000001">020 000 0001</a> · <a href="mailto:info@good.demo.example.com">info@good.demo.example.com</a></p>
<p>Autobedrijf Voorbeeld B.V. · KvK 00000000 · © ${new Date().getFullYear()}</p></footer>
</body></html>`;

export const FIXTURE_POOR_SITE = `<html><head><title>welkom</title>
<script src="/js/jquery-1.4.2.min.js"></script></head>
<body bgcolor="#ffffff"><center><font face="Comic Sans MS" size="5">Welkom bij Kapsalon Voorbeeld</font></center>
<table width="800"><tr><td><marquee>Nu ook op zaterdag open!</marquee></td></tr></table>
<table><tr><td><a href="fotos.html">Foto's</a></td></tr></table>
<table><tr><td>Mail: jan.voorbeeld@poor.demo.example.com</td></tr></table>
<p>&copy; 2014 Kapsalon Voorbeeld</p></body></html>`;

export const FIXTURE_PARKED_SITE = `<!doctype html><html><head><title>Under construction</title></head>
<body><h1>Website in aanbouw</h1><p>Binnenkort online.</p></body></html>`;

export const FIXTURE_MEDIOCRE_SITE = `<!doctype html>
<html lang="nl"><head><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Schildersbedrijf Voorbeeld</title></head>
<body><h1>Schildersbedrijf Voorbeeld</h1>
<p>Binnen- en buitenschilderwerk in de regio.</p>
<nav><a href="/werk">Ons werk</a><a href="/contact">Contact</a></nav>
<p>Telefoon 020 000 0009</p>
<p>Voorbeeld Schilders Vof — © ${new Date().getFullYear() - 1}</p></body></html>`;

export const FIXTURE_CONTACT_PAGE = `<!doctype html><html lang="nl"><head><title>Contact</title></head>
<body><h1>Contact</h1><p>Mail ons: <a href="mailto:info@mediocre.demo.example.com">info@mediocre.demo.example.com</a></p></body></html>`;

type DemoSite = { status?: number; html?: string; error?: "timeout" | "dns" };

export const DEMO_SITES: Record<string, Record<string, DemoSite>> = {
  "good.demo.example.com": { "/": { html: FIXTURE_GOOD_SITE } },
  "poor.demo.example.com": { "/": { html: FIXTURE_POOR_SITE } },
  "parked.demo.example.com": { "/": { html: FIXTURE_PARKED_SITE } },
  "mediocre.demo.example.com": {
    "/": { html: FIXTURE_MEDIOCRE_SITE },
    "/contact": { html: FIXTURE_CONTACT_PAGE },
  },
  "error.demo.example.com": { "/": { status: 500, html: "Internal Server Error" } },
  "timeout.demo.example.com": { "/": { error: "timeout" } },
};

/** Fetcher die demo-websites uit het geheugen serveert (geen netwerk). */
export function createDemoFetcher(): PageFetcher {
  return async (url: string): Promise<FetchedPage> => {
    const u = new URL(url);
    const site = DEMO_SITES[u.hostname];
    if (!site) throw new PageFetchError(`Domein ${u.hostname} niet gevonden (DNS)`, "dns");
    const page = site[u.pathname.replace(/\/+$/, "") || "/"] ?? { status: 404, html: "Not found" };
    if (page.error === "timeout") throw new PageFetchError("Geen reactie binnen 10s", "timeout");
    if (page.error === "dns") throw new PageFetchError("Domein niet gevonden (DNS)", "dns");
    const body = page.html ?? "";
    return {
      requestedUrl: url,
      finalUrl: u.toString(),
      status: page.status ?? 200,
      contentType: "text/html; charset=utf-8",
      body,
      redirects: [],
      timeMs: 120 + body.length / 50,
      bytes: body.length,
      truncated: false,
    };
  };
}

// --------------------------------------------------------------------------
// Demo-plaatsen
// --------------------------------------------------------------------------
interface DemoPlace {
  name: string;
  category: string;
  city: string;
  postal: string;
  street: string;
  dLat: number;
  dLng: number;
  website?: string;
  rating?: number;
  reviews?: number;
  status?: string;
  hours?: boolean;
}

const P: DemoPlace[] = [
  { name: "Kapsalon Vecht", category: "kapper", city: "Weesp", postal: "1381 AA", street: "Voorbeeldstraat 1", dLat: 0.001, dLng: 0.002, rating: 4.8, reviews: 142, hours: true },
  { name: "Kapsalon Retro", category: "kapper", city: "Weesp", postal: "1381 AB", street: "Voorbeeldstraat 2", dLat: 0.003, dLng: -0.002, website: "http://poor.demo.example.com", rating: 4.3, reviews: 37, hours: true },
  { name: "Barbershop Brug", category: "barber", city: "Diemen", postal: "1111 AA", street: "Voorbeeldlaan 3", dLat: -0.02, dLng: -0.07, website: "https://www.instagram.com/demo.barbershop", rating: 4.9, reviews: 211, hours: true },
  { name: "Autobedrijf Modern", category: "garage", city: "Weesp", postal: "1382 AA", street: "Voorbeeldweg 4", dLat: 0.005, dLng: 0.01, website: "https://good.demo.example.com", rating: 4.6, reviews: 98, hours: true },
  { name: "Garage Oud & Vertrouwd", category: "garage", city: "Muiden", postal: "1398 AA", street: "Voorbeeldkade 5", dLat: 0.02, dLng: 0.02, website: "http://timeout.demo.example.com", rating: 4.1, reviews: 23, hours: true },
  { name: "Autobedrijf Gesloten", category: "autobedrijf", city: "Weesp", postal: "1383 AA", street: "Voorbeeldweg 6", dLat: 0.004, dLng: 0.004, status: "CLOSED_PERMANENTLY", reviews: 4 },
  { name: "Rijschool Start", category: "rijschool", city: "Bussum", postal: "1401 AA", street: "Voorbeeldplein 7", dLat: -0.04, dLng: 0.12, website: "https://parked.demo.example.com", rating: 4.7, reviews: 64 },
  { name: "Sportschool Kracht", category: "sportschool", city: "Weesp", postal: "1384 AA", street: "Voorbeeldpad 8", dLat: -0.003, dLng: 0.006, website: "https://error.demo.example.com", rating: 4.0, reviews: 51, hours: true },
  { name: "Fysiotherapie Beweging", category: "fysiotherapie", city: "Diemen", postal: "1112 AA", street: "Voorbeeldhof 9", dLat: -0.025, dLng: -0.06, rating: 4.9, reviews: 88, hours: true },
  { name: "Schoonheidssalon Glow", category: "schoonheidssalon", city: "Weesp", postal: "1381 AC", street: "Voorbeeldstraat 10", dLat: 0.002, dLng: 0.001, website: "https://www.facebook.com/demo.glow", rating: 4.8, reviews: 19, hours: true },
  { name: "Nagelstudio Pink", category: "nagelstudio", city: "Weesp", postal: "1381 AD", street: "Voorbeeldstraat 11", dLat: 0.0015, dLng: 0.0025, rating: 4.6, reviews: 12 },
  { name: "Restaurant De Molen", category: "restaurant", city: "Weesp", postal: "1381 AE", street: "Voorbeeldgracht 12", dLat: 0.0005, dLng: -0.001, rating: 4.4, reviews: 356, hours: true },
  { name: "Café Het Hoekje", category: "café", city: "Muiden", postal: "1398 AB", street: "Voorbeeldkade 13", dLat: 0.021, dLng: 0.019, rating: 4.2, reviews: 77, status: "CLOSED_TEMPORARILY" },
  { name: "Loodgieter Snel", category: "loodgieter", city: "Weesp", postal: "1382 AB", street: "Voorbeeldweg 14", dLat: 0.006, dLng: 0.008, rating: 4.5, reviews: 31 },
  { name: "Elektricien Stroom", category: "elektricien", city: "Hilversum", postal: "1211 AA", street: "Voorbeeldlaan 15", dLat: -0.08, dLng: 0.13, rating: 4.7, reviews: 45, hours: true },
  { name: "Schilders Kleur", category: "schilder", city: "Weesp", postal: "1383 AB", street: "Voorbeeldweg 16", dLat: 0.007, dLng: -0.004, website: "https://mediocre.demo.example.com", rating: 4.6, reviews: 27, hours: true },
  { name: "Hovenier Groen", category: "hovenier", city: "Weesp", postal: "1384 AB", street: "Voorbeeldpad 17", dLat: -0.006, dLng: 0.01, rating: 5.0, reviews: 8 },
  { name: "Schoonmaakbedrijf Glans", category: "schoonmaakbedrijf", city: "Diemen", postal: "1113 AA", street: "Voorbeeldhof 18", dLat: -0.03, dLng: -0.05, rating: 4.1, reviews: 14 },
  { name: "Makelaardij Thuis", category: "makelaar", city: "Weesp", postal: "1381 AF", street: "Voorbeeldstraat 19", dLat: 0.001, dLng: -0.003, website: "https://good.demo.example.com/makelaar", rating: 4.5, reviews: 61, hours: true },
  { name: "Buurtwinkel Om De Hoek", category: "lokale winkel", city: "Weesp", postal: "1381 AG", street: "Voorbeeldstraat 20", dLat: 0.002, dLng: -0.004, rating: 4.3, reviews: 103, hours: true },
  { name: "Kapper Ver Weg", category: "kapper", city: "Utrecht", postal: "3511 AA", street: "Voorbeeldsingel 21", dLat: -0.22, dLng: 0.08, reviews: 50 },
];

function toRawPlace(p: DemoPlace, i: number): RawPlace {
  const [route, ...num] = p.street.split(" ");
  return {
    id: `demo-place-${i + 1}`,
    displayName: { text: `[DEMO] ${p.name}` },
    formattedAddress: `${p.street}, ${p.postal} ${p.city}, Nederland`,
    addressComponents: [
      { longText: route, shortText: route, types: ["route"] },
      { longText: num.join(" "), shortText: num.join(" "), types: ["street_number"] },
      { longText: p.postal, shortText: p.postal, types: ["postal_code"] },
      { longText: p.city, shortText: p.city, types: ["locality", "political"] },
    ],
    location: { latitude: DEMO_CENTER.latitude + p.dLat, longitude: DEMO_CENTER.longitude + p.dLng },
    websiteUri: p.website,
    nationalPhoneNumber: `020 000 ${String(1000 + i).padStart(4, "0")}`,
    googleMapsUri: `https://maps.google.com/?cid=demo-${i + 1}`,
    rating: p.rating,
    userRatingCount: p.reviews,
    businessStatus: p.status ?? "OPERATIONAL",
    primaryType: p.category,
    regularOpeningHours: p.hours
      ? {
          weekdayDescriptions: [
            "maandag: 09:00–17:30", "dinsdag: 09:00–17:30", "woensdag: 09:00–17:30",
            "donderdag: 09:00–21:00", "vrijdag: 09:00–17:30", "zaterdag: 09:00–16:00", "zondag: Gesloten",
          ],
        }
      : undefined,
  };
}

export const DEMO_RAW_PLACES: RawPlace[] = P.map(toRawPlace);
const DEMO_CATEGORY_BY_ID = new Map(P.map((p, i) => [`demo-place-${i + 1}`, p.category]));

/** Nep-Places-client. Weigert te werken als DEMO_MODE niet aan staat. */
export class DemoPlacesClient implements PlacesClient {
  readonly kind = "demo" as const;
  requestCount = 0;

  constructor() {
    if (!isDemoMode()) throw new Error("DemoPlacesClient is alleen beschikbaar met DEMO_MODE=true");
  }

  async geocode(location: string) {
    this.requestCount++;
    return { ...DEMO_CENTER, formattedAddress: `${location} (demo-coördinaten Weesp)` };
  }

  async textSearch(p: TextSearchParams): Promise<TextSearchResult> {
    this.requestCount++;
    const q = p.query.toLowerCase();
    const matches = DEMO_RAW_PLACES.filter((pl) => {
      const cat = DEMO_CATEGORY_BY_ID.get(pl.id) ?? "";
      return cat === q || cat.includes(q) || q.includes(cat);
    });
    const offset = p.pageToken ? Number(p.pageToken) : 0;
    const page = matches.slice(offset, offset + p.pageSize);
    const next = offset + p.pageSize < matches.length ? String(offset + p.pageSize) : undefined;
    return { places: page, nextPageToken: next };
  }
}
