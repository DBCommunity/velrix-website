import { brand } from "@/lib/brand";
export const metadata = { title: "Terms of service" };
export default function Terms() {
  return (
    <div className="wrap prose">
      <h1>Terms of service</h1>
      <p className="note">Draft — seller entity, governing law and dispute terms must be completed and reviewed before launch.</p>
      <h2>Orders</h2><p>By placing an order you confirm the information you provide is accurate. We may cancel and refund an order if a product is unavailable or an error occurred in pricing.</p>
      <h2>Prices & payment</h2><p>Prices are in U.S. dollars. Payment is handled securely by Stripe. Applicable sales tax is shown at checkout.</p>
      <h2>Shipping & returns</h2><p>See our <a href="/shipping">Shipping</a> and <a href="/returns">Returns</a> pages.</p>
      <h2>Product use</h2><p>Follow the included instructions. Our products are pet accessories and are not intended to diagnose, treat or prevent any condition. Consult your veterinarian about your pet&apos;s health.</p>
      <h2>Liability</h2><p>To the extent permitted by law, our liability is limited to the amount you paid for the product.</p>
      <h2>Contact</h2><p>{brand.name} · {brand.supportEmail}</p>
    </div>
  );
}
