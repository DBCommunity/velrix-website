/**
 * Server-side only. Prospects (garages die een brief met QR-code krijgen)
 * en de publieke lookup voor de persoonlijke landingspagina /voor/<slug>.
 *
 * Aangeroepen vanuit api/admin/index.js (Hobby-limiet: geen eigen function).
 *   - resource=prospects      — admin-only CRUD + bulk-import
 *   - resource=prospect-page  — publiek, GET ?slug=..., geeft UITSLUITEND
 *                               naam + plaats terug en telt het bezoek
 */
import crypto from "node:crypto";

const STATUSES = ["nieuw", "brief verstuurd", "bezocht", "demo gepland", "klant", "geen interesse"];
const EDITABLE = ["name", "city", "address", "postal_code", "contact_name", "phone", "email", "notes", "status", "letter_sent_at"];
const MAX_LEN = 300;

/** "Autobedrijf Jansen & Zn." → "autobedrijf-jansen-zn-4k9x" (suffix maakt de slug onraadbaar). */
export function makeSlug(name) {
  const base = String(name)
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 40) || "garage";
  const suffix = crypto.randomBytes(3).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "x").slice(0, 4);
  return `${base}-${suffix}`;
}

function clean(body) {
  const out = {};
  for (const k of EDITABLE) {
    if (body[k] === undefined) continue;
    const v = body[k] === null ? null : String(body[k]).trim().slice(0, k === "notes" ? 2000 : MAX_LEN);
    out[k] = v === "" ? null : v;
  }
  if (out.status !== undefined && !STATUSES.includes(out.status)) throw Object.assign(new Error("Ongeldige status."), { status: 400 });
  if (out.letter_sent_at && !/^\d{4}-\d{2}-\d{2}$/.test(out.letter_sent_at)) throw Object.assign(new Error("Ongeldige datum."), { status: 400 });
  return out;
}

export async function handleProspects(req, res, supabase) {
  try {
    if (req.method === "GET") {
      const { data, error } = await supabase.from("prospects").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      res.status(200).json(data || []);
      return;
    }

    if (req.method === "POST") {
      // Eén prospect ({name,...}) of een lijst ({items:[...]}) voor bulk-import.
      const items = Array.isArray(req.body?.items) ? req.body.items : [req.body || {}];
      if (items.length === 0 || items.length > 500) { res.status(400).json({ error: "Tussen 1 en 500 garages per keer." }); return; }
      const rows = items.map((it) => {
        const row = clean(it);
        if (!row.name) throw Object.assign(new Error("Elke garage heeft een naam nodig."), { status: 400 });
        return { ...row, slug: makeSlug(row.name) };
      });
      const { data, error } = await supabase.from("prospects").insert(rows).select();
      if (error) throw error;
      res.status(201).json(data);
      return;
    }

    const { id } = req.query || {};
    if (!id) { res.status(400).json({ error: "Ontbrekend id." }); return; }

    if (req.method === "PUT") {
      const updates = clean(req.body || {});
      if (updates.name === null) { res.status(400).json({ error: "Naam mag niet leeg zijn." }); return; }
      const { data, error } = await supabase.from("prospects").update(updates).eq("id", id).select().maybeSingle();
      if (error) throw error;
      if (!data) { res.status(404).json({ error: "Prospect niet gevonden." }); return; }
      res.status(200).json(data);
      return;
    }

    if (req.method === "DELETE") {
      const { error } = await supabase.from("prospects").delete().eq("id", id);
      if (error) throw error;
      res.status(200).json({ ok: true });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err) {
    if (err.status === 400) { res.status(400).json({ error: err.message }); return; }
    console.error("prospects mislukt:", err);
    res.status(500).json({ error: "Er ging iets mis met de prospects." });
  }
}

export async function handleProspectPage(req, res, supabase) {
  if (req.method !== "GET") { res.status(405).json({ error: "Method not allowed" }); return; }
  const slug = String(req.query?.slug || "");
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) { res.status(404).json({ error: "Niet gevonden." }); return; }

  const { data } = await supabase.from("prospects").select("name, city").eq("slug", slug).maybeSingle();
  if (!data) { res.status(404).json({ error: "Niet gevonden." }); return; }

  // Previews vanuit de admin tellen niet mee als bezoek.
  if (req.query?.preview !== "1") {
    const { error } = await supabase.rpc("record_prospect_visit", { p_slug: slug });
    if (error) console.error("bezoek registreren mislukt:", error.message);
  }

  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ name: data.name, city: data.city });
}
