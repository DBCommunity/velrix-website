import React, { useEffect } from "react";
import { CheckCircle2, Mail } from "lucide-react";
import SiteNav from "../components/SiteNav.jsx";
import SiteFooter from "../components/SiteFooter.jsx";

/** /betaald — landingspagina na een Mollie-betaling (redirectUrl in api/_mollie.js). */
export default function Paid() {
  useEffect(() => { document.title = "Bedankt — VELRIX"; }, []);
  return (
    <div className="paid-page">
      <style>{`
        .paid-page { --ink:#0a0b0d; --border-strong:#34383f; --gold:#c9a668; --gold-dim:#8a733f; --text:#f3f1ec; --text-muted:#9a9c9f;
          background: var(--ink); color: var(--text); min-height:100vh; font-family:'Inter',ui-sans-serif,system-ui,sans-serif; -webkit-font-smoothing: antialiased; }
        .paid-hero { max-width: 600px; margin: 0 auto; padding: 130px 16px 100px; text-align:center; }
        .paid-hero h1 { font-family:'Fraunces',ui-serif,Georgia,serif; font-size: clamp(2rem, 4vw, 2.7rem); font-weight:500; margin-top:18px; }
        .paid-hero p { margin-top:14px; font-size:16.5px; line-height:1.65; color: var(--text-muted); }
        .paid-hero a { display:inline-flex; align-items:center; gap:8px; margin-top:28px; padding:13px 22px; border-radius:10px; border:1px solid var(--border-strong); color: var(--text); text-decoration:none; }
        .paid-hero a:hover { border-color: var(--gold-dim); }
      `}</style>
      <SiteNav />
      <main className="paid-hero">
        <CheckCircle2 size={44} color="#c9a668" strokeWidth={1.6} />
        <h1>Bedankt, we gaan voor u aan de slag</h1>
        <p>
          Is uw betaling gelukt? Dan ontvangt u binnen één werkdag een mail met de volgende stappen voor de installatie.
          Het maandbedrag wordt voortaan automatisch geïncasseerd. Uw facturen vindt u in uw klantportaal.
        </p>
        <p>Ging er iets mis met betalen? Neem gerust contact met ons op, dan sturen we een nieuwe link.</p>
        <a href="mailto:daniel@velrix.nl"><Mail size={16} /> daniel@velrix.nl</a>
      </main>
      <SiteFooter />
    </div>
  );
}
