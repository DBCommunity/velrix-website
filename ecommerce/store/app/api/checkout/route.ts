import { NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe";
import { encodeCart, sanitizeCart } from "@/lib/cart";
import { getBySku } from "@/lib/products";
import { brand } from "@/lib/brand";

export async function POST(req: Request) {
  const stripe = getStripe();
  if (!stripe) return NextResponse.json({ error: "Checkout is not live yet. Please check back soon." }, { status: 503 });

  const body = await req.json().catch(() => null);
  const lines = sanitizeCart(body?.items);
  if (!lines.length) return NextResponse.json({ error: "Your cart is empty." }, { status: 400 });

  const utm = typeof body?.utm === "object" && body.utm ? JSON.stringify(body.utm).slice(0, 450) : "";
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: lines.map((l) => {
      const p = getBySku(l.sku)!;
      return { quantity: l.qty, price_data: { currency: "usd", unit_amount: p.priceCents, product_data: { name: p.name } } };
    }),
    shipping_address_collection: { allowed_countries: ["US", "CA"] },
    shipping_options: [
      { shipping_rate_data: { type: "fixed_amount", display_name: "Free standard shipping (3–7 business days)", fixed_amount: { amount: 0, currency: "usd" } } },
    ],
    phone_number_collection: { enabled: true },
    allow_promotion_codes: true,
    metadata: { cart: encodeCart(lines), utm },
    success_url: `${brand.url}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${brand.url}/cart`,
  });
  return NextResponse.json({ url: session.url });
}
