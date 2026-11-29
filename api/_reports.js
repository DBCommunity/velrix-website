/**
 * Server-side only. Maandrapport per klant: "VELRIX nam deze maand X
 * gesprekken aan en plande Y afspraken". Doel: de klant elke maand laten
 * zien wat VELRIX oplevert, zodat er minder klanten opzeggen.
 *
 * Wordt aangeroepen vanuit api/admin/index.js (?resource=monthly-report):
 *   - door Vercel Cron (zie vercel.json), op de 1e van de maand, met
 *     header "Authorization: Bearer $CRON_SECRET";
 *   - of handmatig door een VELRIX-admin, optioneel met ?dry=1
 *     (alleen berekenen, niets versturen) en ?period=YYYY-MM.
 *
 * Verstuurt via Resend (RESEND_API_KEY, REPORT_FROM_EMAIL). Idempotent:
 * monthly_reports heeft unique(organization_id, period), dus een tweede
 * run in dezelfde maand slaat al verstuurde rapporten over.
 */

function previousMonth(now = new Date()) {
  const y = now.getUTCMonth() === 0 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
  const m = now.getUTCMonth() === 0 ? 12 : now.getUTCMonth();
  return `${y}-${String(m).padStart(2, "0")}`;
}

function periodRange(period) {
  const [y, m] = period.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1));
  const end = new Date(Date.UTC(y, m, 1));
  return { start, end, startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}

const MONTHS = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function renderReportHtml({ orgName, period, stats }) {
  const [y, m] = period.split("-").map(Number);
  const label = `${MONTHS[m - 1]} ${y}`;
  const handled = stats.calls_total - stats.calls_missed;
  const row = (k, v) => `<tr><td style="padding:10px 0;color:#555;border-bottom:1px solid #eee">${k}</td><td style="padding:10px 0;text-align:right;font-weight:600;border-bottom:1px solid #eee">${v}</td></tr>`;
  return `<!doctype html><html><body style="margin:0;background:#f6f5f2;font-family:Arial,Helvetica,sans-serif;color:#111">
<div style="max-width:560px;margin:0 auto;padding:32px 20px">
  <p style="font-size:13px;letter-spacing:.08em;color:#8a733f;text-transform:uppercase;margin:0">VELRIX maandrapport · ${label}</p>
  <h1 style="font-size:24px;margin:10px 0 6px">${escapeHtml(orgName)}</h1>
  <p style="color:#555;margin:0 0 22px">Dit deed je digitale receptionist deze maand voor je.</p>
  <div style="background:#fff;border-radius:12px;padding:8px 20px">
    <table style="width:100%;border-collapse:collapse;font-size:15px">
      ${row("Gesprekken aangenomen", handled)}
      ${row("Doorverbonden naar jullie", stats.calls_transferred)}
      ${row("Afspraken gepland", stats.appointments_total)}
      ${row("Totaal gebeld", stats.calls_total)}
    </table>
  </div>
  <p style="color:#555;font-size:14px;line-height:1.6;margin-top:22px">Elk gesprek dat VELRIX aannam, was anders mogelijk een voicemail geweest, of een klant bij de garage verderop. Vragen of wensen? Antwoord gewoon op deze mail.</p>
  <p style="color:#999;font-size:12px;margin-top:28px">VELRIX · Intelligent systems for business · www.velrix.nl</p>
</div></body></html>`;
}

async function sendEmail(to, subject, html) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.REPORT_FROM_EMAIL || "VELRIX <rapport@velrix.nl>",
      reply_to: process.env.REPORT_REPLY_TO || "daniel@velrix.nl",
      to,
      subject,
      html,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Resend-fout ${res.status}: ${body.slice(0, 200)}`);
  }
}

async function statsFor(supabase, orgId, range) {
  const count = (q) => q.then(({ count }) => count || 0);
  const calls = () => supabase.from("calls").select("id", { count: "exact", head: true })
    .eq("organization_id", orgId).gte("datum_tijd", range.start.toISOString()).lt("datum_tijd", range.end.toISOString());
  const [calls_total, calls_missed, calls_transferred, appointments_total] = await Promise.all([
    count(calls()),
    count(calls().eq("status", "gemist")),
    count(calls().eq("status", "doorverbonden")),
    count(supabase.from("appointments").select("id", { count: "exact", head: true })
      .eq("organization_id", orgId).gte("datum", range.startDate).lt("datum", range.endDate).neq("status", "geannuleerd")),
  ]);
  return { calls_total, calls_missed, calls_transferred, appointments_total };
}

export async function runMonthlyReports(supabase, { period, dryRun }) {
  period = period && /^\d{4}-\d{2}$/.test(period) ? period : previousMonth();
  const range = periodRange(period);
  const canSend = Boolean(process.env.RESEND_API_KEY);

  const { data: subs, error } = await supabase
    .from("subscriptions")
    .select("organization_id, billing_email, report_opt_out, organizations(name)")
    .eq("status", "actief");
  if (error) throw error;

  const { data: already } = await supabase.from("monthly_reports").select("organization_id").eq("period", range.startDate);
  const done = new Set((already || []).map((r) => r.organization_id));

  const results = [];
  const seen = new Set();
  for (const s of subs || []) {
    if (seen.has(s.organization_id)) continue; // één rapport per organisatie
    seen.add(s.organization_id);
    const orgName = s.organizations?.name || "Uw bedrijf";
    const result = { organization_id: s.organization_id, name: orgName, to: s.billing_email || null };

    if (s.report_opt_out) { results.push({ ...result, skipped: "opt-out" }); continue; }
    if (done.has(s.organization_id)) { results.push({ ...result, skipped: "al verstuurd" }); continue; }

    const stats = await statsFor(supabase, s.organization_id, range);
    Object.assign(result, stats);

    if (!s.billing_email) { results.push({ ...result, skipped: "geen e-mailadres" }); continue; }
    if (stats.calls_total === 0 && stats.appointments_total === 0) { results.push({ ...result, skipped: "geen activiteit" }); continue; }
    if (dryRun || !canSend) { results.push({ ...result, skipped: dryRun ? "dry-run" : "RESEND_API_KEY ontbreekt" }); continue; }

    try {
      const [y, m] = period.split("-").map(Number);
      await sendEmail(s.billing_email, `Je VELRIX-rapport over ${MONTHS[m - 1]}: ${stats.calls_total - stats.calls_missed} gesprekken aangenomen`, renderReportHtml({ orgName, period, stats }));
      await supabase.from("monthly_reports").insert({
        organization_id: s.organization_id, period: range.startDate,
        calls_total: stats.calls_total, calls_missed: stats.calls_missed,
        appointments_total: stats.appointments_total, sent_to: [s.billing_email],
      });
      results.push({ ...result, sent: true });
    } catch (err) {
      console.error("maandrapport mislukt voor", s.organization_id, err.message);
      results.push({ ...result, error: "verzenden mislukt" });
    }
  }
  return { period, results };
}
