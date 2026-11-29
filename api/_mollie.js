/**
 * Server-side only. Mollie-incasso voor VELRIX-abonnementen.
 *
 * Geen SDK-dependency: drie REST-calls via fetch. Underscore-prefix =
 * geen eigen Vercel Function (Hobby-limiet van 12 is bereikt); de
 * handlers hieronder worden aangeroepen vanuit api/admin/index.js.
 *
 * Flow:
 *   1. Admin klikt "Betaallink" bij een abonnement
 *      → createPaymentLink(): Mollie-klant + eerste betaling
 *        (setup + eerste maand, sequenceType "first" = machtiging).
 *   2. Klant betaalt via iDEAL/creditcard → Mollie roept de webhook aan.
 *   3. handleWebhook(): haalt de betaling ZELF op bij Mollie (de body van
 *      de webhook bevat alleen een id en wordt nooit vertrouwd), maakt
 *      een factuurrij (idempotent op mollie_payment_id) en start na de
 *      eerste betaling een maandelijkse Mollie-subscription.
 *   4. Elke maand incasseert Mollie automatisch → zelfde webhook →
 *      nieuwe factuurrij "betaald" (of "verlopen" bij een storno/fout).
 *
 * Env: MOLLIE_API_KEY (test_... of live_...), PUBLIC_BASE_URL
 * (default https://www.velrix.nl).
 */

const MOLLIE = "https://api.mollie.com/v2";
const VAT = 0.21;

export function isMollieConfigured() {
  return Boolean(process.env.MOLLIE_API_KEY);
}

function baseUrl() {
  return (process.env.PUBLIC_BASE_URL || "https://www.velrix.nl").replace(/\/$/, "");
}

function webhookUrl() {
  return `${baseUrl()}/api/admin/index?resource=mollie-webhook`;
}

async function mollie(path, { method = "GET", body } = {}) {
  const res = await fetch(`${MOLLIE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.MOLLIE_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.detail || `Mollie-fout (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Bedrag excl. btw → Mollie-amount incl. btw, als string met 2 decimalen. */
export function inclVat(exVat) {
  return (Math.round(Number(exVat) * (1 + VAT) * 100) / 100).toFixed(2);
}

function nextMonth(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()));
  return d.toISOString().slice(0, 10);
}

/**
 * Maakt (of hergebruikt) de Mollie-klant en een eerste betaling.
 * Retourneert de bijgewerkte subscription-rij inclusief payment_link.
 */
export async function createPaymentLink(supabase, subscription, orgName) {
  const price = Number(subscription.price_monthly);
  const setup = Number(subscription.setup_fee || 0);
  if (!(price > 0)) throw Object.assign(new Error("Vul eerst een maandbedrag in."), { status: 400 });
  if (!subscription.billing_email) throw Object.assign(new Error("Vul eerst een factuur-e-mailadres in."), { status: 400 });
  if (subscription.mollie_subscription_id) throw Object.assign(new Error("Dit abonnement wordt al automatisch geïncasseerd."), { status: 400 });

  let customerId = subscription.mollie_customer_id;
  if (!customerId) {
    const customer = await mollie("/customers", {
      method: "POST",
      body: { name: orgName, email: subscription.billing_email, metadata: { organization_id: subscription.organization_id } },
    });
    customerId = customer.id;
  }

  const payment = await mollie("/payments", {
    method: "POST",
    body: {
      amount: { currency: "EUR", value: inclVat(setup + price) },
      description: `VELRIX ${subscription.plan_name}: ${setup > 0 ? "setup + " : ""}eerste maand`,
      customerId,
      sequenceType: "first",
      redirectUrl: `${baseUrl()}/betaald`,
      webhookUrl: webhookUrl(),
      metadata: { subscription_id: subscription.id, kind: "first" },
    },
  });

  const link = payment._links?.checkout?.href || null;
  const { data, error } = await supabase
    .from("subscriptions")
    .update({ mollie_customer_id: customerId, payment_link: link })
    .eq("id", subscription.id)
    .select()
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Stopt de maandelijkse incasso bij Mollie. */
export async function cancelMollieSubscription(supabase, subscription) {
  if (subscription.mollie_customer_id && subscription.mollie_subscription_id) {
    try {
      await mollie(`/customers/${subscription.mollie_customer_id}/subscriptions/${subscription.mollie_subscription_id}`, { method: "DELETE" });
    } catch (err) {
      // 404/410 = al gestopt bij Mollie; prima.
      if (err.status !== 404 && err.status !== 410 && err.status !== 422) throw err;
    }
  }
  const { data, error } = await supabase
    .from("subscriptions")
    .update({ mollie_subscription_id: null, payment_link: null, status: "opgezegd" })
    .eq("id", subscription.id)
    .select()
    .maybeSingle();
  if (error) throw error;
  return data;
}

function invoiceNumber(payment) {
  const d = new Date(payment.paidAt || payment.createdAt || Date.now());
  return `VX-${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}-${payment.id.replace(/^tr_/, "").slice(-6).toUpperCase()}`;
}

/** Mollie-webhook. Altijd 200 terug zodra we de betaling kennen, anders blijft Mollie herhalen. */
export async function handleWebhook(req, res, supabase) {
  if (req.method !== "POST") { res.status(405).end(); return; }
  if (!isMollieConfigured()) { res.status(503).end(); return; }

  const id = req.body?.id;
  if (!id || typeof id !== "string" || !/^tr_[A-Za-z0-9]+$/.test(id)) { res.status(400).end(); return; }

  let payment;
  try {
    payment = await mollie(`/payments/${id}`);
  } catch (err) {
    // Onbekend id: geen informatie lekken, gewoon 200 (Mollie-advies).
    if (err.status === 404) { res.status(200).end(); return; }
    console.error("mollie webhook — ophalen betaling mislukt:", err.message);
    res.status(500).end();
    return;
  }

  // Subscription vinden: eerste betaling via metadata, terugkerende via
  // de Mollie-subscription-id die we na de eerste betaling opsloegen.
  let sub = null;
  const subId = payment.metadata?.subscription_id;
  if (subId) {
    ({ data: sub } = await supabase.from("subscriptions").select("*").eq("id", subId).maybeSingle());
  }
  if (!sub && payment.subscriptionId) {
    ({ data: sub } = await supabase.from("subscriptions").select("*").eq("mollie_subscription_id", payment.subscriptionId).maybeSingle());
  }
  if (!sub) { console.warn("mollie webhook — geen abonnement voor betaling", payment.id); res.status(200).end(); return; }

  const isPaid = payment.status === "paid";
  const isFailed = ["failed", "expired", "canceled"].includes(payment.status);
  const isRecurring = payment.sequenceType === "recurring";

  // Alleen definitieve statussen boeken. Een mislukte EERSTE betaling is
  // geen factuur (klant heeft nog niets afgenomen); een mislukte
  // terugkerende incasso wel (bedrag blijft verschuldigd).
  if (isPaid || (isFailed && isRecurring)) {
    const total = Number(payment.amount.value);
    const subtotal = Math.round((total / (1 + VAT)) * 100) / 100;
    const { error } = await supabase.from("invoices").upsert({
      organization_id: sub.organization_id,
      invoice_number: invoiceNumber(payment),
      issue_date: (payment.paidAt || payment.createdAt).slice(0, 10),
      description: payment.description,
      subtotal,
      tax: Math.round((total - subtotal) * 100) / 100,
      total,
      currency: payment.amount.currency,
      status: isPaid ? "betaald" : "verlopen",
      paid_at: isPaid ? payment.paidAt : null,
      mollie_payment_id: payment.id,
    }, { onConflict: "mollie_payment_id" });
    if (error) { console.error("mollie webhook — factuur opslaan mislukt:", error); res.status(500).end(); return; }
  }

  // Na een geslaagde eerste betaling: maandelijkse incasso starten.
  if (isPaid && payment.sequenceType === "first" && !sub.mollie_subscription_id) {
    try {
      const mSub = await mollie(`/customers/${payment.customerId}/subscriptions`, {
        method: "POST",
        body: {
          amount: { currency: "EUR", value: inclVat(sub.price_monthly) },
          interval: "1 month",
          startDate: nextMonth(new Date(payment.paidAt)),
          description: `VELRIX ${sub.plan_name} (${sub.id.slice(0, 8)})`,
          webhookUrl: webhookUrl(),
          metadata: { subscription_id: sub.id },
        },
      });
      await supabase.from("subscriptions")
        .update({ mollie_subscription_id: mSub.id, payment_link: null, status: "actief" })
        .eq("id", sub.id);
    } catch (err) {
      console.error("mollie webhook — subscription starten mislukt:", err.message);
      res.status(500).end(); // Mollie probeert het opnieuw
      return;
    }
  }

  res.status(200).end();
}
