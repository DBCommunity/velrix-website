import React, { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { PlayCircle, CalendarCheck, PhoneCall, Clock, Wrench } from "lucide-react";
import Calculator from "./Calculator.jsx";
import { useBooking } from "../components/BookingProvider.jsx";

/**
 * /voor/:slug — persoonlijke landingspagina voor één garage, bereikt via
 * de QR-code in de brief. Haalt alleen naam + plaats op (en telt het
 * bezoek; ?preview=1 vanuit de admin telt niet mee). Onbekende slug →
 * gewoon de generieke versie, nooit een foutpagina voor een prospect.
 */
export default function ProspectLanding() {
  const { slug } = useParams();
  const [sp] = useSearchParams();
  const { openBooking } = useBooking();
  const [garage, setGarage] = useState(null);

  useEffect(() => {
    // Niet laten indexeren: dit zijn persoonlijke pagina's.
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const preview = sp.get("preview") === "1" ? "&preview=1" : "";
    fetch(`/api/admin/index?resource=prospect-page&slug=${encodeURIComponent(slug)}${preview}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && d?.name) setGarage(d); })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const name = garage?.name;

  return (
    <Calculator
      pageTitle={name ? `${name} — VELRIX` : undefined}
      eyebrow={name ? `Speciaal voor ${name}${garage.city ? `, ${garage.city}` : ""}` : undefined}
      heading={name ? `Hoeveel klanten mist ${name} per maand?` : undefined}
      intro={name
        ? "U staat in de werkplaats, de telefoon gaat, en de klant belt de garage verderop. Schuif de getallen naar uw eigen situatie en zie wat dat kost."
        : undefined}
    >
      <style>{`
        .pl-section { margin-top: 72px; }
        .pl-section h2 { font-size: clamp(1.6rem, 3vw, 2.1rem); text-align:center; }
        .pl-steps { display:grid; gap:16px; grid-template-columns: 1fr; margin-top: 32px; }
        @media (min-width: 760px) { .pl-steps { grid-template-columns: repeat(3, 1fr); } }
        .pl-step { background: var(--surface); border:1px solid var(--border); border-radius:14px; padding:22px; }
        .pl-step svg { color: var(--gold); }
        .pl-step h3 { font-size:16px; font-weight:600; margin-top:12px; }
        .pl-step p { color: var(--text-muted); font-size:14.5px; line-height:1.6; margin-top:6px; }
        .pl-cta { margin-top: 56px; text-align:center; background: var(--surface); border:1px solid var(--gold-dim); border-radius:16px; padding: 36px 20px; }
        .pl-cta p { color: var(--text-muted); margin: 10px auto 0; max-width: 520px; line-height:1.6; }
        .pl-cta-actions { display:flex; flex-wrap:wrap; justify-content:center; gap:12px; margin-top:22px; }
      `}</style>

      <section className="pl-section">
        <h2>Zo werkt het</h2>
        <div className="pl-steps">
          <div className="pl-step">
            <PhoneCall size={22} />
            <h3>Klant belt, VELRIX neemt op</h3>
            <p>Dag en nacht, ook als u onder een auto ligt. Vriendelijk, in het Nederlands, met uw openingstijden en prijzen.</p>
          </div>
          <div className="pl-step">
            <CalendarCheck size={22} />
            <h3>Afspraak staat direct in uw agenda</h3>
            <p>APK, onderhoud of reparatie: de receptionist plant het in op een vrij moment. Lastige vragen verbindt hij door.</p>
          </div>
          <div className="pl-step">
            <Wrench size={22} />
            <h3>U blijft gewoon sleutelen</h3>
            <p>Wij richten alles in. U schakelt alleen uw telefoon door; dat kost u vijf minuten.</p>
          </div>
        </div>
      </section>

      <section className="pl-cta">
        <h2 style={{ fontSize: "clamp(1.5rem, 3vw, 2rem)" }}>Hoor eerst hoe het klinkt</h2>
        <p>Geen verkooppraatje: luister naar een echt gesprek over een APK-afspraak. Bevalt het? Plan dan een korte kennismaking op een moment dat u schikt.</p>
        <div className="pl-cta-actions">
          <Link to="/demo" className="btn-gold"><PlayCircle size={17} /> Luister naar de demo</Link>
          <button className="btn-ghost" onClick={openBooking}><Clock size={16} /> Plan 15 minuten</button>
        </div>
      </section>
    </Calculator>
  );
}
