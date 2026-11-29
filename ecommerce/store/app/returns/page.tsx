import { brand } from "@/lib/brand";
export const metadata = { title: "Returns" };
export default function Returns() {
  return (
    <div className="wrap prose">
      <h1>Returns & happy-cat guarantee</h1>
      <p className="note">Draft policy — to be reviewed before launch.</p>
      <h2>{brand.returnWindowDays}-day guarantee</h2>
      <p>If your cat doesn&apos;t take to Flow within {brand.returnWindowDays} days of delivery, email {brand.supportEmail} with your order number. We&apos;ll send return instructions.</p>
      <h2>Conditions</h2>
      <ul>
        <li>Return all included parts. Products should be clean and undamaged beyond normal testing.</li>
        <li>Used filters and opened filter packs can&apos;t be returned for hygiene reasons.</li>
        <li>Refunds go back to your original payment method within 5–10 business days after we receive the return.</li>
      </ul>
      <h2>Defective or damaged items</h2>
      <p>If something arrives broken or stops working within 12 months, contact us — we&apos;ll replace it or refund you, and you won&apos;t pay return shipping.</p>
    </div>
  );
}
