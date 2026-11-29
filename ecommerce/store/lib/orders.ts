import type Stripe from "stripe";
import { getDb } from "./supabase";
import { decodeCart } from "./cart";
import { getBySku } from "./products";
import { autoForwardLimitCents, getSupplier } from "./supplier";

const orderNumberFrom = (sessionId: string) => "PW-" + sessionId.slice(-8).toUpperCase();

/** Idempotent: safe to call multiple times for the same Stripe session. */
export async function recordPaidOrder(session: Stripe.Checkout.Session) {
  const db = getDb();
  if (!db) throw new Error("Database not configured");

  const existing = await db.from("orders").select("id").eq("stripe_session_id", session.id).maybeSingle();
  if (existing.data) return existing.data;

  const lines = decodeCart(session.metadata?.cart ?? "");
  const items = lines.map((l) => {
    const p = getBySku(l.sku)!;
    return { sku: p.sku, name: p.name, qty: l.qty, unit_cents: p.priceCents, supplierVariantId: p.supplierVariantId };
  });
  const productCost = lines.reduce((sum, l) => sum + getBySku(l.sku)!.estCostCents * l.qty, 0);
  const total = session.amount_total ?? 0;
  // Shipping details moved under collected_information in newer Stripe API versions.
  const ship =
    (session as unknown as { collected_information?: { shipping_details?: Stripe.Checkout.Session.CollectedInformation.ShippingDetails } })
      .collected_information?.shipping_details ?? null;
  const addr = ship?.address ?? session.customer_details?.address ?? null;
  const name = ship?.name ?? session.customer_details?.name ?? "";
  const email = session.customer_details?.email ?? "";
  const orderNumber = orderNumberFrom(session.id);

  const { data: order, error } = await db
    .from("orders")
    .insert({
      order_number: orderNumber,
      stripe_session_id: session.id,
      email,
      customer_name: name,
      shipping_address: addr,
      items: items.map(({ supplierVariantId, ...rest }) => rest),
      revenue_cents: total,
      shipping_cents: session.total_details?.amount_shipping ?? 0,
      tax_cents: session.total_details?.amount_tax ?? 0,
      product_cost_cents: productCost,
      payment_fee_cents: Math.round(total * 0.0325 + 30), // estimate; reconciled from Stripe balance later
      status: "paid",
      utm: session.metadata?.utm ? JSON.parse(session.metadata.utm) : null,
    })
    .select()
    .single();
  if (error) throw error;

  // Forward to supplier (or park for review).
  const supplier = getSupplier();
  let result: Awaited<ReturnType<typeof supplier.createOrder>>;
  if (!addr?.line1 || !addr.country) result = { status: "needs_review", reason: "Missing shipping address" };
  else if (total > autoForwardLimitCents()) result = { status: "needs_review", reason: "Above auto-forward limit" };
  else {
    try {
      result = await supplier.createOrder({
        orderNumber,
        customer: { name, email, phone: session.customer_details?.phone ?? undefined },
        address: {
          line1: addr.line1, line2: addr.line2 ?? undefined, city: addr.city ?? "",
          state: addr.state ?? "", postalCode: addr.postal_code ?? "", country: addr.country,
        },
        items: items.map((i) => ({ sku: i.sku, qty: i.qty, supplierVariantId: i.supplierVariantId })),
      });
    } catch (e) {
      result = { status: "needs_review", reason: e instanceof Error ? e.message : "Supplier error" };
    }
  }

  await db
    .from("orders")
    .update(
      result.status === "forwarded"
        ? { status: "forwarded", supplier: supplier.name, supplier_order_id: result.supplierOrderId }
        : { status: "needs_review", supplier: supplier.name, supplier_note: result.reason },
    )
    .eq("id", order.id);
  return order;
}

export const publicStatus: Record<string, string> = {
  paid: "Order received",
  needs_review: "Being prepared",
  forwarded: "Being prepared for shipment",
  shipped: "Shipped",
  delivered: "Delivered",
  refunded: "Refunded",
  cancelled: "Cancelled",
};
