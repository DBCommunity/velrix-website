import Link from "next/link";
import { ClearCart } from "./ClearCart";

export const metadata = { title: "Thank you", robots: { index: false } };

export default function Success() {
  return (
    <div className="wrap prose">
      <ClearCart />
      <h1>Thank you — your order is in! 🐾</h1>
      <p>We&apos;ve sent a confirmation to your email. Your order ships within 1–2 business days and you&apos;ll get a tracking link as soon as it&apos;s on its way.</p>
      <p><Link href="/order-status">Check your order status →</Link></p>
    </div>
  );
}
