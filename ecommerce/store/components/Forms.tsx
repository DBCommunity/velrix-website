"use client";
import { useState } from "react";

export function OrderStatusForm() {
  const [state, setState] = useState<{ loading?: boolean; error?: string; data?: Record<string, unknown> }>({});
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setState({ loading: true });
    const res = await fetch("/api/order-status", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderNumber: f.get("orderNumber"), email: f.get("email") }) }).catch(() => null);
    const json = res ? await res.json() : { error: "Network error. Please try again." };
    setState(res?.ok ? { data: json } : { error: json.error });
  }
  const d = state.data as { orderNumber?: string; status?: string; carrier?: string; trackingNumber?: string } | undefined;
  return (
    <>
      <form className="stack" onSubmit={submit}>
        <label>Order number<input name="orderNumber" placeholder="PW-XXXXXXXX" required autoComplete="off" /></label>
        <label>Email used at checkout<input name="email" type="email" required autoComplete="email" /></label>
        <button className="btn" disabled={state.loading}>{state.loading ? "Looking up…" : "Check status"}</button>
      </form>
      <div aria-live="polite" style={{ marginTop: 20 }}>
        {state.error && <p className="msg err">{state.error}</p>}
        {d && (
          <div className="msg">
            <p style={{ margin: 0 }}><strong>Order {d.orderNumber}:</strong> {d.status}</p>
            {d.trackingNumber && <p style={{ margin: "6px 0 0" }}>Tracking: {d.carrier ? `${d.carrier} ` : ""}{d.trackingNumber}</p>}
          </div>
        )}
      </div>
    </>
  );
}

export function ContactForm() {
  const [state, setState] = useState<{ loading?: boolean; error?: string; ok?: boolean }>({});
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget; const f = new FormData(form);
    setState({ loading: true });
    const res = await fetch("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(f.entries())) }).catch(() => null);
    const json = res ? await res.json() : { error: "Network error. Please try again." };
    if (res?.ok) { form.reset(); setState({ ok: true }); } else setState({ error: json.error });
  }
  return (
    <form className="stack" onSubmit={submit}>
      <label>Name<input name="name" autoComplete="name" /></label>
      <label>Email<input name="email" type="email" required autoComplete="email" /></label>
      <label>Order number (optional)<input name="orderNumber" placeholder="PW-XXXXXXXX" /></label>
      <label>Message<textarea name="message" rows={5} required /></label>
      <button className="btn" disabled={state.loading}>{state.loading ? "Sending…" : "Send message"}</button>
      <div aria-live="polite">
        {state.ok && <p className="msg">Thanks! We usually reply within one business day.</p>}
        {state.error && <p className="msg err">{state.error}</p>}
      </div>
    </form>
  );
}
