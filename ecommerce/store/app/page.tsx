import Link from "next/link";
import { FountainArt } from "@/components/FountainArt";
import { faqs } from "@/lib/faq";
import { formatUsd, getProduct } from "@/lib/products";
import { brand } from "@/lib/brand";

export default function Home() {
  const kit = getProduct("flow-starter-kit")!;
  return (
    <>
      <section className="hero">
        <div className="wrap grid">
          <div>
            <p style={{ color: "var(--water)", fontWeight: 700, margin: "0 0 10px" }}>The cordless cat fountain</p>
            <h1>Fresh flowing water. No cord attached.</h1>
            <p className="lead">Flow runs on a rechargeable battery, so you can put it wherever your cat actually hangs out — not just next to an outlet.</p>
            <Link href={`/products/${kit.slug}`} className="btn">Shop the Starter Kit · {formatUsd(kit.priceCents)}</Link>
            <ul className="trust">
              <li>Free U.S. shipping</li>
              <li>{brand.returnWindowDays}-day guarantee</li>
              <li>Ships from the U.S.</li>
            </ul>
          </div>
          <div className="art"><FountainArt /></div>
        </div>
      </section>

      <section className="block alt">
        <div className="wrap">
          <h2>Why cat parents switch to Flow</h2>
          <p className="sub">Cats are picky about water. Flow keeps it moving, filtered and right where they want it.</p>
          <div className="cards">
            <div className="card"><div className="icon" aria-hidden>🔋</div><h3>Truly cordless</h3><p>Rechargeable via USB-C. No cables across the floor, nothing for curious cats to chew.</p></div>
            <div className="card"><div className="icon" aria-hidden>👋</div><h3>Motion-sensing</h3><p>On battery, it flows when your cat approaches and rests when they leave.</p></div>
            <div className="card"><div className="icon" aria-hidden>💧</div><h3>Filtered, flowing water</h3><p>A replaceable filter catches hair and debris so water stays fresher between refills.</p></div>
            <div className="card"><div className="icon" aria-hidden>🧽</div><h3>Easy to clean</h3><p>Simple parts that come apart in seconds. Weekly rinse, monthly filter swap.</p></div>
          </div>
        </div>
      </section>

      <section className="block">
        <div className="wrap">
          <h2>How it works</h2>
          <div className="cards">
            <div className="card"><h3>1. Charge</h3><p>Plug in with the included USB-C cable.</p></div>
            <div className="card"><h3>2. Fill</h3><p>Add up to 3 liters of fresh water.</p></div>
            <div className="card"><h3>3. Place anywhere</h3><p>Bedroom, hallway, by the window — wherever your cat likes to be.</p></div>
          </div>
        </div>
      </section>

      <section className="block alt">
        <div className="wrap">
          <h2>Questions, answered</h2>
          {faqs.slice(0, 4).map((f) => (
            <details className="faq" key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>
          ))}
          <p style={{ marginTop: 20 }}><Link href="/faq">See all FAQs →</Link></p>
        </div>
      </section>

      <section className="block">
        <div className="wrap" style={{ textAlign: "center" }}>
          <h2>Give your cat a better water spot.</h2>
          <p className="sub" style={{ margin: "0 auto 24px" }}>Starter Kit includes the fountain, ~6 months of filters and a splash mat.</p>
          <Link href={`/products/${kit.slug}`} className="btn">Get the Starter Kit</Link>
        </div>
      </section>
    </>
  );
}
