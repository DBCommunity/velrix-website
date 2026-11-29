import { faqs } from "@/lib/faq";
export const metadata = { title: "FAQ" };
export default function Faq() {
  const jsonLd = { "@context": "https://schema.org", "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) };
  return (
    <div className="wrap prose">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <h1>Frequently asked questions</h1>
      {faqs.map((f) => (<details className="faq" key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>))}
    </div>
  );
}
