import React, { useEffect, useMemo, useState } from "react";
import { Loader2, CreditCard, Plus, Pencil, X, Search, Link2, Copy, Ban, Mail } from "lucide-react";
import { adminApi } from "../../lib/adminApi.js";
import DashboardPageStyles from "../../components/DashboardPageStyles.jsx";
import DarkSelect from "../../components/DarkSelect.jsx";

const STATUS_OPTIONS = [
  { value: "actief", label: "actief" },
  { value: "gepauzeerd", label: "gepauzeerd" },
  { value: "opgezegd", label: "opgezegd" },
];
const STATUS_BADGE = { actief: "dp-badge-green", opgezegd: "dp-badge-red", gepauzeerd: "dp-badge-gold" };
const EMPTY_NEW = { organization_id: "", plan_name: "", notes: "", price_monthly: "", setup_fee: "", billing_email: "" };

// Snelkeuze uit de prijstabel op de homepage (bedragen excl. btw).
const PLAN_PRESETS = [
  { value: "Reception", label: "Reception — €995 + €249/mnd", price_monthly: 249, setup_fee: 995 },
  { value: "Reception +", label: "Reception + — €1.495 + €399/mnd", price_monthly: 399, setup_fee: 1495 },
  { value: "Founding customer", label: "Founding customer — €995 + €249/mnd", price_monthly: 249, setup_fee: 995 },
];

const eur = (n) => (n == null || n === "" ? "—" : `€${Number(n).toLocaleString("nl-NL", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`);
const num = (v) => (v === "" || v == null ? null : Number(v));

export default function AdminSubscriptions() {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);
  const [organizations, setOrganizations] = useState([]);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  const [query, setQuery] = useState("");

  // Inline bewerken: losse state per geopende rij, kan het
  // aanmaakformulier nooit beïnvloeden.
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({ plan_name: "", status: "actief", notes: "", price_monthly: "", setup_fee: "", billing_email: "" });
  const [billingBusy, setBillingBusy] = useState(null);
  const [report, setReport] = useState(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState(null);

  const [showForm, setShowForm] = useState(false);
  const [newSub, setNewSub] = useState(EMPTY_NEW);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null);

  const load = () => {
    setLoading(true);
    setError(null);
    Promise.all([adminApi.listSubscriptions(), adminApi.listOrganizations()])
      .then(([subs, orgs]) => { setRows(subs); setOrganizations(orgs); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const orgName = (id) => organizations.find((o) => o.id === id)?.name || "— onbekende organisatie —";

  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((s) => orgName(s.organization_id).toLowerCase().includes(q));
  }, [rows, query, organizations]); // eslint-disable-line react-hooks/exhaustive-deps

  const showToast = (type, msg) => { setToast({ type, msg }); setTimeout(() => setToast(null), 3000); };

  const startEdit = (row) => {
    setEditingId(row.id);
    setEditForm({ plan_name: row.plan_name, status: row.status, notes: row.notes || "", price_monthly: row.price_monthly ?? "", setup_fee: row.setup_fee ?? "", billing_email: row.billing_email || "" });
    setEditError(null);
  };
  const cancelEdit = () => {
    setEditingId(null);
    setEditError(null);
    // Geen API-call — bestaande gegevens blijven exact zoals ze waren.
  };
  const saveEdit = async (id) => {
    setSavingEdit(true);
    setEditError(null);
    try {
      // Uitsluitend plan_name/status/notes — organization_id wordt hier
      // nooit meegestuurd, en de backend negeert dat veld sowieso.
      await adminApi.updateSubscription(id, {
        plan_name: editForm.plan_name, status: editForm.status, notes: editForm.notes,
        price_monthly: num(editForm.price_monthly), setup_fee: num(editForm.setup_fee), billing_email: editForm.billing_email,
      });
      setEditingId(null);
      load(); // server blijft de bron van waarheid
      showToast("success", "Abonnement bijgewerkt");
    } catch (err) {
      setEditError(err.message || "Opslaan mislukt.");
    } finally {
      setSavingEdit(false);
    }
  };

  const createSub = async (e) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      await adminApi.createSubscription({ ...newSub, price_monthly: num(newSub.price_monthly), setup_fee: num(newSub.setup_fee) });
      setShowForm(false);
      setNewSub(EMPTY_NEW);
      load();
      showToast("success", "Abonnement aangemaakt");
    } catch (err) {
      setCreateError(err.message || "Aanmaken mislukt.");
    } finally {
      setCreating(false);
    }
  };

  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); showToast("success", "Betaallink gekopieerd"); }
    catch { showToast("error", "Kopiëren mislukt — selecteer de link handmatig."); }
  };

  const makePaymentLink = async (row) => {
    setBillingBusy(row.id);
    try {
      const updated = await adminApi.createPaymentLink(row.id);
      load();
      if (updated?.payment_link) await copy(updated.payment_link);
    } catch (err) {
      showToast("error", err.message || "Betaallink maken mislukt.");
    } finally {
      setBillingBusy(null);
    }
  };

  const stopBilling = async (row) => {
    if (!window.confirm(`Automatische incasso stoppen voor ${orgName(row.organization_id)}? Het abonnement wordt op 'opgezegd' gezet.`)) return;
    setBillingBusy(row.id);
    try {
      await adminApi.cancelBilling(row.id);
      load();
      showToast("success", "Incasso gestopt");
    } catch (err) {
      showToast("error", err.message || "Stoppen mislukt.");
    } finally {
      setBillingBusy(null);
    }
  };

  const runReport = async (send) => {
    if (send && !window.confirm("Maandrapport over vorige maand nu echt versturen naar alle actieve klanten?")) return;
    setReportBusy(true);
    try { setReport(await adminApi.monthlyReport({ send })); }
    catch (err) { showToast("error", err.message || "Maandrapport mislukt."); }
    finally { setReportBusy(false); }
  };

  const mrr = rows.filter((r) => r.status === "actief").reduce((sum, r) => sum + (Number(r.price_monthly) || 0), 0);

  const billingCell = (s) => {
    if (s.mollie_subscription_id) return <span className="dp-badge dp-badge-green">automatisch</span>;
    if (s.payment_link) return (
      <button className="dp-btn-ghost" style={{ padding: "4px 8px", fontSize: 12 }} onClick={() => copy(s.payment_link)}><Copy size={12} /> Link wacht op betaling</button>
    );
    return <span className="dp-badge dp-badge-gray">handmatig</span>;
  };

  return (
    <div>
      <DashboardPageStyles />
      <div className="dp-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h1 className="dp-title">Abonnementen</h1>
          <p className="dp-sub">Alle actieve, gepauzeerde en opgezegde abonnementen. MRR (actief, excl. btw): <b style={{ color: "var(--text)" }}>{eur(mrr)}</b></p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="dp-btn-ghost" disabled={reportBusy} onClick={() => runReport(false)}>
            {reportBusy ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />} Maandrapport testen
          </button>
          <button className="dp-btn" onClick={() => setShowForm((v) => !v)}><Plus size={15} /> Nieuw abonnement</button>
        </div>
      </div>

      {toast && <div className={`dp-toast ${toast.type === "success" ? "dp-toast-success" : "dp-toast-error"}`}>{toast.msg}</div>}

      {report && (
        <div className="dp-card" style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <strong>Maandrapport {report.period}</strong>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="dp-btn" disabled={reportBusy} onClick={() => runReport(true)}>Nu versturen</button>
              <button className="dp-btn-ghost" onClick={() => setReport(null)}><X size={13} /></button>
            </div>
          </div>
          {report.results.length === 0 ? <p className="dp-sub" style={{ marginTop: 8 }}>Geen actieve abonnementen.</p> : (
            <table className="dp-table" style={{ marginTop: 12 }}>
              <thead><tr><th>Organisatie</th><th>Gesprekken</th><th>Gemist</th><th>Afspraken</th><th>Naar</th><th>Resultaat</th></tr></thead>
              <tbody>
                {report.results.map((r) => (
                  <tr key={r.organization_id}>
                    <td>{r.name}</td><td>{r.calls_total ?? "—"}</td><td>{r.calls_missed ?? "—"}</td><td>{r.appointments_total ?? "—"}</td>
                    <td>{r.to || "—"}</td><td>{r.sent ? "verstuurd" : r.error || r.skipped}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {showForm && (
        <div className="dp-card" style={{ marginBottom: 16 }}>
          <form onSubmit={createSub} className="dp-grid dp-cols-3" style={{ alignItems: "end" }}>
            <div className="dp-field" style={{ marginBottom: 0 }}>
              <label className="dp-label">Organisatie</label>
              <DarkSelect
                value={newSub.organization_id}
                onChange={(val) => setNewSub((f) => ({ ...f, organization_id: val }))}
                options={organizations.map((o) => ({ value: o.id, label: o.name }))}
                placeholder="— Kies een organisatie —"
                searchable
                searchPlaceholder="Zoek organisatie..."
              />
            </div>
            <div className="dp-field" style={{ marginBottom: 0 }}>
              <label className="dp-label">Pakket</label>
              <DarkSelect
                value={PLAN_PRESETS.some((p) => p.value === newSub.plan_name) ? newSub.plan_name : ""}
                onChange={(val) => {
                  const p = PLAN_PRESETS.find((x) => x.value === val);
                  setNewSub((f) => (p ? { ...f, plan_name: p.value, price_monthly: p.price_monthly, setup_fee: p.setup_fee } : f));
                }}
                options={PLAN_PRESETS.map((p) => ({ value: p.value, label: p.label }))}
                placeholder="— Kies een pakket of typ hieronder —"
              />
              <input className="dp-input" style={{ marginTop: 8 }} placeholder="Pakketnaam" value={newSub.plan_name} onChange={(e) => setNewSub((f) => ({ ...f, plan_name: e.target.value }))} required />
            </div>
            <div className="dp-field" style={{ marginBottom: 0 }}>
              <label className="dp-label">Notities (optioneel)</label>
              <input className="dp-input" value={newSub.notes} onChange={(e) => setNewSub((f) => ({ ...f, notes: e.target.value }))} />
            </div>
            <div className="dp-field" style={{ marginBottom: 0 }}>
              <label className="dp-label">Maandbedrag (€, excl. btw)</label>
              <input type="number" step="0.01" min="0" className="dp-input" value={newSub.price_monthly} onChange={(e) => setNewSub((f) => ({ ...f, price_monthly: e.target.value }))} />
            </div>
            <div className="dp-field" style={{ marginBottom: 0 }}>
              <label className="dp-label">Setup (€, excl. btw)</label>
              <input type="number" step="0.01" min="0" className="dp-input" value={newSub.setup_fee} onChange={(e) => setNewSub((f) => ({ ...f, setup_fee: e.target.value }))} />
            </div>
            <div className="dp-field" style={{ marginBottom: 0 }}>
              <label className="dp-label">Factuur-e-mail (voor incasso + maandrapport)</label>
              <input type="email" className="dp-input" value={newSub.billing_email} onChange={(e) => setNewSub((f) => ({ ...f, billing_email: e.target.value }))} />
            </div>
            {createError && <div className="dp-toast dp-toast-error" style={{ gridColumn: "1 / -1", marginBottom: 0 }}>{createError}</div>}
            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" className="dp-btn" disabled={creating || !newSub.organization_id}>
                {creating ? <Loader2 size={14} className="animate-spin" /> : "Aanmaken"}
              </button>
              <button type="button" className="dp-btn-ghost" disabled={creating} onClick={() => setShowForm(false)}>Annuleren</button>
            </div>
          </form>
        </div>
      )}

      <div className="dp-card" style={{ marginBottom: 16 }}>
        <label className="dp-label">Zoeken op organisatie</label>
        <div style={{ position: "relative", maxWidth: 340 }}>
          <Search size={14} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-dim)" }} />
          <input className="dp-input" style={{ paddingLeft: 34 }} placeholder="Organisatienaam..." value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>

      <div className="dp-card" style={{ padding: 0, overflow: "hidden" }}>
        {loading ? <div className="dp-empty"><Loader2 size={20} className="animate-spin" /></div>
          : error ? <div className="dp-empty">{error}</div>
          : visibleRows.length === 0 ? (
            <div className="dp-empty">
              <div className="dp-empty-icon"><CreditCard size={20} /></div>
              {query ? "Geen abonnementen gevonden voor deze organisatie." : "Nog geen abonnementen."}
            </div>
          ) : (
            <table className="dp-table">
              <thead><tr><th>Organisatie</th><th>Pakket</th><th>Per maand</th><th>Status</th><th>Incasso</th><th>Gestart</th><th></th></tr></thead>
              <tbody>
                {visibleRows.map((s) => (
                  <React.Fragment key={s.id}>
                    <tr>
                      <td>{orgName(s.organization_id)}</td>
                      <td>{s.plan_name}</td>
                      <td>{eur(s.price_monthly)}</td>
                      <td><span className={`dp-badge ${STATUS_BADGE[s.status] || "dp-badge-gray"}`}>{s.status}</span></td>
                      <td>{billingCell(s)}</td>
                      <td>{s.started_at}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {s.mollie_subscription_id ? (
                          <button className="dp-btn-ghost" style={{ padding: "5px 9px", fontSize: 12, marginRight: 6 }} disabled={billingBusy === s.id} onClick={() => stopBilling(s)}><Ban size={13} /> Incasso stoppen</button>
                        ) : s.status !== "opgezegd" && (
                          <button className="dp-btn-ghost" style={{ padding: "5px 9px", fontSize: 12, marginRight: 6 }} disabled={billingBusy === s.id} onClick={() => makePaymentLink(s)} title="Maakt een Mollie-betaallink (setup + eerste maand) en kopieert die. Na betaling start de maandelijkse incasso automatisch.">
                            {billingBusy === s.id ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />} Betaallink
                          </button>
                        )}
                        {editingId === s.id ? (
                          <button className="dp-btn-ghost" style={{ padding: "5px 9px", fontSize: 12 }} onClick={cancelEdit}><X size={13} /> Annuleren</button>
                        ) : (
                          <button className="dp-btn-ghost" style={{ padding: "5px 9px", fontSize: 12 }} onClick={() => startEdit(s)}><Pencil size={13} /> Bewerken</button>
                        )}
                      </td>
                    </tr>
                    {editingId === s.id && (
                      <tr>
                        <td colSpan={7} style={{ background: "var(--surface)", padding: "16px 20px" }}>
                          <div className="dp-grid dp-cols-3" style={{ alignItems: "end" }}>
                            <div className="dp-field" style={{ marginBottom: 0 }}>
                              <label className="dp-label">Pakket</label>
                              <input className="dp-input" value={editForm.plan_name} onChange={(e) => setEditForm((f) => ({ ...f, plan_name: e.target.value }))} disabled={savingEdit} />
                            </div>
                            <div className="dp-field" style={{ marginBottom: 0 }}>
                              <label className="dp-label">Status</label>
                              <DarkSelect
                                value={editForm.status}
                                onChange={(val) => setEditForm((f) => ({ ...f, status: val }))}
                                options={STATUS_OPTIONS}
                                hideEmptyOption
                                disabled={savingEdit}
                              />
                            </div>
                            <div className="dp-field" style={{ marginBottom: 0 }}>
                              <label className="dp-label">Notities</label>
                              <input className="dp-input" value={editForm.notes} onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))} disabled={savingEdit} />
                            </div>
                            <div className="dp-field" style={{ marginBottom: 0 }}>
                              <label className="dp-label">Maandbedrag (€, excl. btw)</label>
                              <input type="number" step="0.01" min="0" className="dp-input" value={editForm.price_monthly} onChange={(e) => setEditForm((f) => ({ ...f, price_monthly: e.target.value }))} disabled={savingEdit || Boolean(s.mollie_subscription_id)} title={s.mollie_subscription_id ? "Stop eerst de incasso om het bedrag te wijzigen." : undefined} />
                            </div>
                            <div className="dp-field" style={{ marginBottom: 0 }}>
                              <label className="dp-label">Setup (€, excl. btw)</label>
                              <input type="number" step="0.01" min="0" className="dp-input" value={editForm.setup_fee} onChange={(e) => setEditForm((f) => ({ ...f, setup_fee: e.target.value }))} disabled={savingEdit} />
                            </div>
                            <div className="dp-field" style={{ marginBottom: 0 }}>
                              <label className="dp-label">Factuur-e-mail</label>
                              <input type="email" className="dp-input" value={editForm.billing_email} onChange={(e) => setEditForm((f) => ({ ...f, billing_email: e.target.value }))} disabled={savingEdit} />
                            </div>
                          </div>
                          {editError && <div className="dp-toast dp-toast-error" style={{ marginTop: 12, marginBottom: 0 }}>{editError}</div>}
                          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                            <button className="dp-btn" disabled={savingEdit} onClick={() => saveEdit(s.id)}>
                              {savingEdit ? <Loader2 size={13} className="animate-spin" /> : "Opslaan"}
                            </button>
                            <button className="dp-btn-ghost" disabled={savingEdit} onClick={cancelEdit}>Annuleren</button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          )}
      </div>
    </div>
  );
}
