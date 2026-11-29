import { NextResponse } from "next/server";
import { getDb } from "@/lib/supabase";
import { publicStatus } from "@/lib/orders";

export async function POST(req: Request) {
  const db = getDb();
  if (!db) return NextResponse.json({ error: "Order lookup is not available yet." }, { status: 503 });
  const body = await req.json().catch(() => ({}));
  const orderNumber = String(body?.orderNumber ?? "").trim().toUpperCase().slice(0, 20);
  const email = String(body?.email ?? "").trim().toLowerCase().slice(0, 200);
  if (!orderNumber || !email) return NextResponse.json({ error: "Enter your order number and email." }, { status: 400 });

  const { data } = await db
    .from("orders")
    .select("order_number, created_at, status, carrier, tracking_number, email, items")
    .eq("order_number", orderNumber)
    .maybeSingle();
  // Same message for "not found" and "wrong email" so order numbers can't be probed.
  if (!data || data.email.toLowerCase() !== email) {
    return NextResponse.json({ error: "We couldn't find an order with those details." }, { status: 404 });
  }
  return NextResponse.json({
    orderNumber: data.order_number,
    placed: data.created_at,
    status: publicStatus[data.status] ?? "Processing",
    carrier: data.carrier,
    trackingNumber: data.tracking_number,
    items: data.items,
  });
}
