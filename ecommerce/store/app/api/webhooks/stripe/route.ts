import { NextResponse } from "next/server";
import { getStripe } from "@/lib/stripe";
import { recordPaidOrder } from "@/lib/orders";

export async function POST(req: Request) {
  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) return NextResponse.json({ error: "not configured" }, { status: 503 });

  const sig = req.headers.get("stripe-signature") ?? "";
  let event;
  try {
    event = stripe.webhooks.constructEvent(await req.text(), sig, secret);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }

  if (event.type === "checkout.session.completed" && event.data.object.payment_status === "paid") {
    await recordPaidOrder(event.data.object); // throws → Stripe retries
  }
  return NextResponse.json({ received: true });
}
