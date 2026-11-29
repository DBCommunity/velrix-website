import React, { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Search, Copy, QrCode, ExternalLink, Trash2, Download, Mailbox, Flame } from "lucide-react";
import QRCode from "qrcode";
import { adminApi } from "../../lib/adminApi.js";
import DashboardPageStyles from "../../components/DashboardPageStyles.jsx";
import DarkSelect from "../../components/DarkSelect.jsx";

/**
 * Admin → Prospects. Garages die een brief met QR-code krijgen.
 * Elke prospect heeft een persoonlijke pagina /voor/<slug>; hier zie je
 * wie die bezocht heeft, zodat je weet wie je moet opvolgen.
 */

const SITE = "https://www.velrix.nl";
const STATUSES = ["nieuw", "brief verstuurd", "bezocht", "demo gepland", "klant", "geen interesse"];
const STATUS_OPTIONS = STATUSES.map((s) => ({ value: s, label: s }));
const FILTERS = [
  { value: "", label: "Alle prospects" },
  { value: "hot", label: "🔥 Bezocht, nog geen demo" },
  ...STATUS_OPTIONS,
];

const landingUrl = (p) => `${SITE}/voor/${p.slug}`;
// UTM zodat brief-bezoeken in analytics los te herkennen zijn.
const qrUrl = (p) => `${landingUrl(p)}?utm_source=brief&utm_medium=qr`;

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString("nl-NL", { day: "numeric", month: "short" }) : "—");

/** Plakken uit Google Sheets (tabs) of met puntkomma's: Naam; Plaats; Adres; Postcode; Contactpersoon; Telefoon; E-mail */
function parsePaste(text) {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, city, address, postal_code, contact_name, phone, email] = line.split(/\t|;/).map((x) => (x || "").trim());
      return { name, city, address, postal_code, contact_name, phone, email };
    })
    .filter((r) => r.name && !/^naam$/i.test(r.name)); // kopregel overslaan
}

function csvCell(v) {
  const s = v == null ? "" : String(v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function download(filename, blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function AdminProspects() {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [showImport, setShowImport] = useState(false);
  const [paste, setPaste] = useState("");
  const [importing, setImporting] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const load = () => {
    setLoading(true);
    setError(null);
    adminApi.listProspects()
      .then(setRows)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const showToast = (type, msg) => { setToast({ type, msg }); setTimeout(() => setToast(null), 3000); };

  const parsed = useMemo(() => parsePaste(paste), [paste]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = rows;
    if (filter === "hot") out = out.filter((p) => p.visits > 0 && ["nieuw", "brief verstuurd", "bezocht"].includes(p.status));
    else if (filter) out = out.filter((p) => p.status === filter);
    if (q) out = out.filter((p) => `${p.name} ${p.city || ""}`.toLowerCase().includes(q));
    // Warmste leads bovenaan.
    return [...out].sort((a, b) => (b.last_visit_at || "").localeCompare(a.last_visit_at || "") || b.created_at.localeCompare(a.created_at));
  }, [rows, query, filter]);

  const stats = useMemo(() => ({
    total: rows.length,
    sent: rows.filter((p) => p.letter_sent_at || p.status !== "nieuw").length,
    visited: rows.filter((p) => p.visits > 0).length,
    demos: rows.filter((p) => p.status === "demo gepland").length,
    clients: rows.filter((p) => p.status === "klant").length,
  }), [rows]);

  const runImport = async () => {
    if (parsed.length === 0) return;
    setImporting(true);
    try {
      const created = await adminApi.createProspects(parsed);
      setPaste("");
      setShowImport(false);
      load();
      showToast("success", `${created.length} garages toegevoegd`);
    } catch (err) {
      showToast("error", err.message || "Importeren mislukt.");
    } finally {
      setImporting(false);
    }
  };

  const update = async (p, body) => {
    setBusyId(p.id);
    try {
      const updated = await adminApi.updateProspect(p.id, body);
      setRows((rs) => rs.map((r) => (r.id === p.id ? updated : r)));
    } catch (err) {
      showToast("error", err.message || "Opslaan mislukt.");
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (p) => {
    if (!window.confirm(`${p.name} verwijderen? De persoonlijke link werkt daarna niet meer (de bezoeker ziet dan de algemene versie).`)) return;
    setBusyId(p.id);
    try {
      await adminApi.deleteProspect(p.id);
      setRows((rs) => rs.filter((r) => r.id !== p.id));
    } catch (err) {
      showToast("error", err.message || "Verwijderen mislukt.");
    } finally {
      setBusyId(null);
    }
  };

  const copyLink = async (p) => {
    try { await navigator.clipboard.writeText(landingUrl(p)); showToast("success", "Link gekopieerd"); }
    catch { showToast("error", "Kopiëren mislukt."); }
  };

  const downloadQr = async (p) => {
    const dataUrl = await QRCode.toDataURL(qrUrl(p), { width: 1024, margin: 2, errorCorrectionLevel: "M" });
    const blob = await (await fetch(dataUrl)).blob();
    download(`qr-${p.slug}.png`, blob);
  };

  /** Voor printen/samenvoegen in Word of een printservice: één regel per garage. */
  const exportCsv = () => {
    const list = visible;
    const header = ["naam", "contactpersoon", "adres", "postcode", "plaats", "persoonlijke_link", "qr_link"];
    const lines = [header.join(";"), ...list.map((p) => [p.name, p.contact_name, p.address, p.postal_code, p.city, landingUrl(p), qrUrl(p)].map(csvCell).join(";"))];
    download(`velrix-prospects-${new Date().toISOString().slice(0, 10)}.csv`, new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
  };

  const markSent = async () => {
    const todo = visible.filter((p) => p.status === "nieuw");
    if (todo.length === 0) { showToast("error", "Geen prospects met status 'nieuw' in deze lijst."); return; }
    if (!window.confirm(`${todo.length} garages op 'brief verstuurd' zetten (datum vandaag)?`)) return;
    const today = new Date().toISOString().slice(0, 10);
    for (const p of todo) {
      // Sequentieel: houdt het simpel en blijft ruim binnen rate limits.
      // eslint-disable-next-line no-await-in-loop
      await update(p, { status: "brief verstuurd", letter_sent_at: today });
    }
    showToast("success", `${todo.length} gemarkeerd als verstuurd`);
  };

  return (
    <div>
      <DashboardPageStyles />
      <div className="dp-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h1 className="dp-title">Prospects</h1>
          <p className="dp-sub">Garages die een brief met QR-code krijgen. Iedere garage heeft een eigen pagina; hier zie je wie hem bekeken heeft.</p>
        </div>
        <button className="dp-btn" onClick={() => setShowImport((v) => !v)}><Plus size={15} /> Garages toevoegen</button>
      </div>

      {toast && <div className={`dp-toast ${toast.type === "success" ? "dp-toast-success" : "dp-toast-error"}`}>{toast.msg}</div>}

      <div className="dp-grid dp-cols-4" style={{ marginBottom: 16 }}>
        <div className="dp-card"><div className="dp-kpi-label">Garages</div><div className="dp-kpi-value">{stats.total}</div></div>
        <div className="dp-card"><div className="dp-kpi-label">Brief verstuurd</div><div className="dp-kpi-value">{stats.sent}</div></div>
        <div className="dp-card"><div className="dp-kpi-label">Pagina bekeken</div><div className="dp-kpi-value">{stats.visited}{stats.sent > 0 && <span style={{ fontSize: 14, color: "var(--text-dim)" }}> ({Math.round((stats.visited / stats.sent) * 100)}%)</span>}</div></div>
        <div className="dp-card"><div className="dp-kpi-label">Demo / klant</div><div className="dp-kpi-value">{stats.demos} / {stats.clients}</div></div>
      </div>

      {showImport && (
        <div className="dp-card" style={{ marginBottom: 16 }}>
          <label className="dp-label">Plak hier je lijst (rechtstreeks uit Google Sheets, of gescheiden door puntkomma's)</label>
          <p className="dp-sub" style={{ marginBottom: 8 }}>Kolommen: <b>Naam</b>; Plaats; Adres; Postcode; Contactpersoon; Telefoon; E-mail. Alleen de naam is verplicht.</p>
          <textarea
            className="dp-textarea"
            rows={8}
            style={{ width: "100%", fontFamily: "ui-monospace, monospace", fontSize: 13 }}
            placeholder={"Autobedrijf Jansen; Utrecht; Kanaalweg 12; 3526 KL; Peter Jansen\nGarage De Vries; Zeist; Steynlaan 4; 3701 EC"}
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
          />
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
            <button className="dp-btn" disabled={importing || parsed.length === 0} onClick={runImport}>
              {importing ? <Loader2 size={14} className="animate-spin" /> : `${parsed.length} garage${parsed.length === 1 ? "" : "s"} toevoegen`}
            </button>
            <button className="dp-btn-ghost" disabled={importing} onClick={() => setShowImport(false)}>Annuleren</button>
            {parsed[0] && <span className="dp-sub">Eerste: {parsed[0].name}{parsed[0].city ? `, ${parsed[0].city}` : ""}</span>}
          </div>
        </div>
      )}

      <div className="dp-card" style={{ marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
        <div style={{ flex: "1 1 240px" }}>
          <label className="dp-label">Zoeken</label>
          <div style={{ position: "relative" }}>
            <Search size={14} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-dim)" }} />
            <input className="dp-input" style={{ paddingLeft: 34 }} placeholder="Naam of plaats..." value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>
        <div style={{ flex: "1 1 220px" }}>
          <label className="dp-label">Filter</label>
          <DarkSelect value={filter} onChange={setFilter} options={FILTERS} hideEmptyOption />
        </div>
        <button className="dp-btn-ghost" onClick={exportCsv} disabled={visible.length === 0} title="Voor brieven samenvoegen in Word of bij een printservice"><Download size={14} /> CSV voor brieven</button>
        <button className="dp-btn-ghost" onClick={markSent} disabled={visible.length === 0}><Mailbox size={14} /> Markeer als verstuurd</button>
      </div>

      <div className="dp-card" style={{ padding: 0, overflowX: "auto" }}>
        {loading ? <div className="dp-empty"><Loader2 size={20} className="animate-spin" /></div>
          : error ? <div className="dp-empty">{error}</div>
          : visible.length === 0 ? (
            <div className="dp-empty">
              <div className="dp-empty-icon"><Mailbox size={20} /></div>
              {rows.length === 0 ? "Nog geen garages. Klik op 'Garages toevoegen' en plak je lijst." : "Geen garages voor dit filter."}
            </div>
          ) : (
            <table className="dp-table">
              <thead><tr><th>Garage</th><th>Status</th><th>Bekeken</th><th>Brief</th><th style={{ minWidth: 200 }}></th></tr></thead>
              <tbody>
                {visible.map((p) => {
                  const hot = p.visits > 0 && ["nieuw", "brief verstuurd", "bezocht"].includes(p.status);
                  return (
                    <tr key={p.id}>
                      <td>
                        <div style={{ fontWeight: 500, color: "var(--text)" }}>{hot && <Flame size={13} style={{ color: "#e07a6b", marginRight: 4, verticalAlign: -1 }} />}{p.name}</div>
                        <div style={{ fontSize: 12.5, color: "var(--text-dim)" }}>{[p.contact_name, p.city].filter(Boolean).join(" · ") || "—"}</div>
                      </td>
                      <td style={{ minWidth: 170 }}>
                        <DarkSelect value={p.status} onChange={(val) => update(p, { status: val })} options={STATUS_OPTIONS} hideEmptyOption disabled={busyId === p.id} />
                      </td>
                      <td>
                        {p.visits > 0
                          ? <><span className="dp-badge dp-badge-gold">{p.visits}×</span> <span style={{ fontSize: 12.5, color: "var(--text-dim)" }}>laatst {fmtDate(p.last_visit_at)}</span></>
                          : <span style={{ color: "var(--text-dim)" }}>nog niet</span>}
                      </td>
                      <td>{fmtDate(p.letter_sent_at)}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <button className="dp-btn-ghost" style={{ padding: "5px 8px", fontSize: 12, marginRight: 4 }} onClick={() => copyLink(p)} title="Link kopiëren"><Copy size={13} /></button>
                        <button className="dp-btn-ghost" style={{ padding: "5px 8px", fontSize: 12, marginRight: 4 }} onClick={() => downloadQr(p)} title="QR-code downloaden (PNG)"><QrCode size={13} /> QR</button>
                        <a className="dp-btn-ghost" style={{ padding: "5px 8px", fontSize: 12, marginRight: 4, display: "inline-flex" }} href={`/voor/${p.slug}?preview=1`} target="_blank" rel="noreferrer" title="Bekijken (telt niet als bezoek)"><ExternalLink size={13} /></a>
                        <button className="dp-btn-ghost" style={{ padding: "5px 8px", fontSize: 12 }} onClick={() => remove(p)} disabled={busyId === p.id} title="Verwijderen"><Trash2 size={13} /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
      </div>
    </div>
  );
}
