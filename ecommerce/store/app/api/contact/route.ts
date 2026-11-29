import { NextResponse } from "next/server";
import { getDb } from "@/lib/supabase";

const ESCALATE = /\b(lawyer|attorney|sue|lawsuit|chargeback|dispute|injur|fire|burn|smoke|press|journalist|influencer|wholesale|bulk)\b/i;

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const email = String(body?.email ?? "").trim().slice(0, 200);
  const message = String(body?.message ?? "").trim().slice(0, 4000);
  if (!/^\S+@\S+\.\S+$/.test(email) || message.length < 5) {
    return NextResponse.json({ error: "Please add a valid email and a short message." }, { status: 400 });
  }
  const db = getDb();
  if (!db) return NextResponse.json({ error: "Messaging is not live yet — please email us directly." }, { status: 503 });
  const { error } = await db.from("support_tickets").insert({
    email,
    name: String(body?.name ?? "").slice(0, 120) || null,
    order_number: String(body?.orderNumber ?? "").slice(0, 20) || null,
    message,
    escalate: ESCALATE.test(message),
  });
  if (error) return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
