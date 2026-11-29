import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, PhoneMissed, Copy, Check } from "lucide-react";
import SiteNav from "../components/SiteNav.jsx";
import SiteFooter from "../components/SiteFooter.jsx";
import { useBooking } from "../components/BookingProvider.jsx";

/**
 * /calculator — "Wat kost een gemist telefoontje?"
 *
 * Verkooptool: een garage-eigenaar vult 4 getallen in en ziet direct
 * hoeveel omzet er per maand/jaar wegloopt door gemiste oproepen.
 * Alle waarden staan ook in de URL (?oproepen=..&gemist=..), zodat een
 * berekening na een koud belletje als link naar de prospect kan worden
 * gestuurd ("ik heb het voor u uitgerekend").
 */

const VELRIX_MAAND = 249; // instapprijs Reception, zie Home.jsx Pricing

const FIELDS = [
  { key: "oproepen", label: "Inkomende oproepen per dag", min: 1, max: 150, step: 1, def: 20, suffix: "" },
  { key: "gemist", label: "Percentage dat je mist (in de werkplaats, na sluitingstijd, in gesprek)", min: 0, max: 80, step: 1, def: 15, suffix: "%" },
  { key: "conversie", label: "Percentage oproepen dat een afspraak oplevert", min: 5, max: 90, step: 1, def: 30, suffix: "%" },
  { key: "bon", label: "Gemiddelde werkorder (€)", min: 50, max: 2000, step: 10, def: 280, suffix: "" },
];

const eur = (n) => `€${Math.round(n).toLocaleString("nl-NL")}`;

function readParams(sp) {
  const out = {};
  for (const f of FIELDS) {
    const v = Number(sp.get(f.key));
    out[f.key] = Number.isFinite(v) && sp.has(f.key) ? Math.min(f.max, Math.max(f.min, v)) : f.def;
  }
  return out;
}

/**
 * Props (allemaal optioneel) — gebruikt door de persoonlijke
 * landingspagina /voor/<slug> (ProspectLanding.jsx) om dezelfde
 * calculator met een eigen kop en extra secties te tonen.
 */
export default function Calculator({ pageTitle, heading, intro, eyebrow, children } = {}) {
  const { openBooking } = useBooking();
  const [sp, setSp] = useSearchParams();
  const [vals, setVals] = useState(() => readParams(sp));
  const [copied, setCopied] = useState(false);

  useEffect(() => { document.title = pageTitle || "Wat kost een gemist telefoontje? — VELRIX"; }, [pageTitle]);

  useEffect(() => {
    const next = new URLSearchParams();
    for (const f of FIELDS) next.set(f.key, String(vals[f.key]));
    setSp(next, { replace: true });
  }, [vals, setSp]);

  const r = useMemo(() => {
    const werkdagen = 22;
    // Ca. 1 op 3 bellers die geen gehoor krijgt belt de garage
    // later alsnog terug; de rest belt de volgende garage.
    const verlorenAandeel = 0.67;
    const gemistPerMaand = vals.oproepen * (vals.gemist / 100) * werkdagen;
    const verlorenKlanten = gemistPerMaand * verlorenAandeel * (vals.conversie / 100);
    const maand = verlorenKlanten * vals.bon;
    return {
      gemistPerMaand,
      verlorenKlanten,
      maand,
      jaar: maand * 12,
      roi: maand / VELRIX_MAAND,
    };
  }, [vals]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard niet beschikbaar */ }
  };

  return (
    <div className="calc-page">
      <style>{`
        .calc-page { --ink:#0a0b0d; --surface:#15171b; --border:#24272d; --border-strong:#34383f;
          --gold:#c9a668; --gold-bright:#e6cd94; --gold-dim:#8a733f; --text:#f3f1ec; --text-muted:#9a9c9f; --red:#e07a6b;
          background: var(--ink); color: var(--text); min-height:100vh; font-family:'Inter',ui-sans-serif,system-ui,sans-serif; -webkit-font-smoothing: antialiased; }
        .calc-page h1, .calc-page h2 { font-family:'Fraunces',ui-serif,Georgia,serif; letter-spacing:-.01em; font-weight:500; }
        .calc-wrap { max-width: 1080px; margin: 0 auto; padding: 120px 16px 90px; }
        .calc-head { text-align:center; max-width: 680px; margin: 0 auto 48px; }
        .calc-head h1 { font-size: clamp(2rem, 4.2vw, 2.9rem); }
        .calc-head p { margin-top:14px; color: var(--text-muted); font-size:16.5px; line-height:1.65; }
        .calc-grid { display:grid; gap:24px; grid-template-columns: 1fr; }
        @media (min-width: 900px) { .calc-grid { grid-template-columns: 1.1fr 1fr; } }
        .calc-card { background: var(--surface); border:1px solid var(--border); border-radius:16px; padding:28px; }
        .calc-field + .calc-field { margin-top:26px; }
        .calc-label { display:flex; justify-content:space-between; gap:16px; font-size:14.5px; color: var(--text-muted); line-height:1.4; }
        .calc-label b { color: var(--text); font-variant-numeric: tabular-nums; white-space:nowrap; }
        .calc-range { width:100%; margin-top:12px; accent-color: var(--gold); }
        .calc-result { display:flex; flex-direction:column; }
        .calc-eyebrow { display:flex; align-items:center; gap:8px; color: var(--red); font-size:13px; letter-spacing:.08em; text-transform:uppercase; font-weight:600; }
        .calc-big { font-family:'Fraunces',ui-serif,Georgia,serif; font-size: clamp(2.6rem, 6vw, 3.6rem); margin-top:10px; font-variant-numeric: tabular-nums; }
        .calc-sub { color: var(--text-muted); margin-top:4px; }
        .calc-stats { display:grid; grid-template-columns: 1fr 1fr; gap:12px; margin-top:24px; }
        .calc-stat { border:1px solid var(--border); border-radius:12px; padding:14px; }
        .calc-stat span { display:block; font-size:12.5px; color: var(--text-muted); }
        .calc-stat strong { display:block; font-size:20px; margin-top:4px; font-variant-numeric: tabular-nums; }
        .calc-roi { margin-top:20px; padding:16px; border-radius:12px; background: rgba(201,166,104,.08); border:1px solid var(--gold-dim); font-size:15px; line-height:1.55; }
        .calc-actions { display:flex; flex-wrap:wrap; gap:12px; margin-top:auto; padding-top:24px; }
        .btn-gold { display:inline-flex; align-items:center; gap:8px; padding:14px 24px; border-radius:10px; border:none; cursor:pointer;
          background: linear-gradient(150deg, var(--gold-bright), var(--gold)); color:#17130a; font-weight:600; font-size:15px; }
        .btn-ghost { display:inline-flex; align-items:center; gap:8px; padding:14px 20px; border-radius:10px; border:1px solid var(--border-strong); color: var(--text); font-weight:500; font-size:15px; text-decoration:none; background: rgba(255,255,255,.02); cursor:pointer; }
        .btn-ghost:hover { border-color: var(--gold-dim); }
        .calc-note { margin-top:28px; font-size:13px; color: var(--text-muted); line-height:1.6; text-align:center; }
      `}</style>
      <SiteNav />
      <main className="calc-wrap">
        <div className="calc-head">
          {eyebrow && <div className="calc-eyebrow" style={{ justifyContent: "center", color: "var(--gold)", marginBottom: 14 }}>{eyebrow}</div>}
          <h1>{heading || "Wat kost een gemist telefoontje jouw garage?"}</h1>
          <p>{intro || "Vul vier getallen in. Je ziet direct hoeveel omzet er elke maand naar de concurrent gaat, omdat er niemand opneemt."}</p>
        </div>

        <div className="calc-grid">
          <section className="calc-card" aria-label="Invoer">
            {FIELDS.map((f) => (
              <div className="calc-field" key={f.key}>
                <label className="calc-label" htmlFor={`calc-${f.key}`}>
                  {f.label}
                  <b>{f.key === "bon" ? eur(vals[f.key]) : `${vals[f.key]}${f.suffix}`}</b>
                </label>
                <input
                  id={`calc-${f.key}`}
                  className="calc-range"
                  type="range"
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  value={vals[f.key]}
                  onChange={(e) => setVals((v) => ({ ...v, [f.key]: Number(e.target.value) }))}
                />
              </div>
            ))}
          </section>

          <section className="calc-card calc-result" aria-live="polite">
            <div className="calc-eyebrow"><PhoneMissed size={15} /> Misgelopen omzet</div>
            <div className="calc-big">{eur(r.maand)}</div>
            <div className="calc-sub">per maand, ofwel <b style={{ color: "var(--text)" }}>{eur(r.jaar)}</b> per jaar</div>

            <div className="calc-stats">
              <div className="calc-stat"><span>Gemiste oproepen / maand</span><strong>{Math.round(r.gemistPerMaand)}</strong></div>
              <div className="calc-stat"><span>Verloren klanten / maand</span><strong>{Math.round(r.verlorenKlanten)}</strong></div>
            </div>

            <div className="calc-roi">
              VELRIX neemt elke oproep op, 24/7, en plant de afspraak direct in je agenda.
              {r.roi >= 1
                ? <> Bij deze cijfers verdien je het maandbedrag <b>{r.roi.toFixed(1).replace(".", ",")}×</b> terug.</>
                : <> Bij deze cijfers is het verlies nog beperkt. Laten we samen kijken of het voor jou loont.</>}
            </div>

            <div className="calc-actions">
              <button className="btn-gold" onClick={openBooking}>Stop het lek: plan 15 min <ArrowRight size={16} /></button>
              <Link to="/demo" className="btn-ghost">Hoor de demo</Link>
              <button className="btn-ghost" onClick={copyLink} aria-label="Kopieer link naar deze berekening">
                {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Gekopieerd" : "Deel berekening"}
              </button>
            </div>
          </section>
        </div>

        <p className="calc-note">
          Rekenmodel: 22 werkdagen per maand. We nemen aan dat ca. 1 op 3 bellers zonder gehoor later terugbelt; die tellen we niet als verlies.
          Het is een schatting, geen garantie.
        </p>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
