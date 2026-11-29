import { brand } from "@/lib/brand";
export const metadata = { title: "Shipping" };
export default function Shipping() {
  return (
    <div className="wrap prose">
      <h1>Shipping</h1>
      <p className="note">Draft policy — final carrier details are confirmed with our fulfillment partner before launch.</p>
      <h2>Where we ship</h2><p>We ship to the United States and Canada.</p>
      <h2>Costs</h2><p>Standard shipping is free on all U.S. orders. Canadian shipping rates are shown at checkout.</p>
      <h2>Timing</h2>
      <p>Orders are processed in {brand.shipping.processingDays} and ship from {brand.shipping.shipsFrom}. Typical delivery in the contiguous U.S. is {brand.shipping.deliveryDays} after shipment. Alaska, Hawaii, U.S. territories and Canada may take longer.</p>
      <p>If we can&apos;t ship within the time stated, we&apos;ll email you with a revised date and the option to cancel for a full refund.</p>
      <h2>Tracking</h2><p>You&apos;ll receive a tracking link by email once your order ships. You can also check our <a href="/order-status">order status page</a>.</p>
      <h2>Lost or damaged packages</h2><p>Contact us within 14 days of the expected delivery date and we&apos;ll make it right with a replacement or refund.</p>
    </div>
  );
}
