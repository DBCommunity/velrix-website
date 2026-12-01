"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "./api";

export interface OutreachPanelData {
  id: string;
  status: string;
  email: string;
  subject: string;
  body: string;
  sent_at: string | null;
  error: string | null;
  provider: string | null;
  review_note: string | null;
  unsubscribed_at: string | null;
}

export interface ReadinessCheck {
  id: string;
  label: string;
  passed: boolean;
  detail?: string;
  needsConfirmation?: boolean;
}

const STATUS_TEXT: Record<string, string> = {
  draft: "Concept",
  approved: "In wachtrij (vorige poging mislukt, opnieuw proberen kan)",
  sending: "Wordt verstuurd…",
  sent: "Verstuurd",
  failed: "Mislukt",
  bounced: "Gebounced",
};

export function OutreachPanel({
  companyId,
  outreach,
  checks,
  footerPreview,
  draftBlockedReason,
  history,
}: {
  companyId: string;
  outreach: OutreachPanelData | null;
  checks: ReadinessCheck[];
  footerPreview: string;
  draftBlockedReason: string | null;
  history: { id: string; subject: string; status: string; sent_at: string | null; superseded: boolean }[];
}) {
  const router = useRouter();
  const [subject, setSubject] = useState(outreach?.subject ?? "");
  const [body, setBody] = useState(outreach?.body ?? "");
  const [confirmReview, setConfirmReview] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const editable = outreach && ["draft", "approved"].includes(outreach.status);
  const dirty = editable && (subject !== outreach!.subject || body !== outreach!.body);
  const blocking = checks.filter((c) => !c.passed && !c.needsConfirmation);
  const review = checks.find((c) => !c.passed && c.needsConfirmation);
  const canSend = editable && !dirty && blocking.length === 0 && (!review || (confirmReview && reviewNote.trim().length >= 5));

  async function run(key: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section id="email" className="card space-y-4 p-5" data-testid="outreach-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Verkoopmail</h2>
          <p className="text-sm text-slate-600">
            {outreach ? (
              <>
                <span className={outreach.status === "sent" ? "font-medium text-emerald-700" : outreach.status === "failed" ? "font-medium text-rose-700" : ""}>
                  {STATUS_TEXT[outreach.status] ?? outreach.status}
                </span>{" "}
                · aan {outreach.email}
                {outreach.sent_at && <> · {new Date(outreach.sent_at).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam" })}</>}
                {outreach.provider === "demo" && <> · DEMO (niet echt verstuurd)</>}
              </>
            ) : (
              "Nog geen e-mail."
            )}
          </p>
        </div>
        {(!outreach || editable) && (
          <button
            className="btn-secondary"
            disabled={busy !== null || Boolean(draftBlockedReason)}
            title={draftBlockedReason ?? ""}
            onClick={() =>
              (!dirty || confirm("Je wijzigingen gaan verloren. Opnieuw opstellen?")) &&
              run("draft", async () => {
                const res = await api<{ outreach: OutreachPanelData }>("/api/outreach/draft", { method: "POST", json: { companyId } });
                setSubject(res.outreach.subject);
                setBody(res.outreach.body);
              })
            }
          >
            {busy === "draft" ? "Bezig…" : outreach ? "Opnieuw opstellen" : "E-mail opstellen"}
          </button>
        )}
      </div>
      {!outreach && draftBlockedReason && <p className="text-sm text-slate-500">{draftBlockedReason}</p>}
      {outreach?.unsubscribed_at && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">Ontvanger heeft zich afgemeld via de link in de mail.</p>
      )}
      {outreach?.error && outreach.status !== "sent" && (
        <p className="rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-800">{outreach.error}</p>
      )}

      {outreach && (
        <div className="space-y-3">
          <div>
            <label htmlFor="mail-subject" className="label">Onderwerp</label>
            <input id="mail-subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} disabled={!editable} maxLength={150} />
          </div>
          <div>
            <label htmlFor="mail-body" className="label">Tekst</label>
            <textarea id="mail-body" className="input min-h-[360px] font-[inherit] leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} disabled={!editable} />
          </div>
          <div>
            <span className="label">Wordt automatisch toegevoegd (verplicht, niet te verwijderen)</span>
            <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">{footerPreview}</pre>
          </div>
          {editable && (
            <div className="flex flex-wrap gap-2">
              <button
                className="btn-secondary"
                disabled={!dirty || busy !== null}
                onClick={() => run("save", () => api(`/api/outreach/${outreach.id}`, { method: "PATCH", json: { subject, body } }), "Concept opgeslagen.")}
              >
                {busy === "save" ? "Opslaan…" : "Wijzigingen opslaan"}
              </button>
              <button
                className="btn-danger"
                disabled={busy !== null}
                onClick={() => confirm("Concept annuleren?") && run("cancel", () => api(`/api/outreach/${outreach.id}/cancel`, { method: "POST" }))}
              >
                Annuleren
              </button>
            </div>
          )}
        </div>
      )}

      {outreach && editable && (
        <div className="rounded-lg border border-slate-200 p-4">
          <h3 className="text-sm font-semibold">Controle vóór verzending</h3>
          <ul className="mt-2 space-y-1 text-sm" data-testid="send-checks">
            {checks.map((c) => (
              <li key={c.id} className="flex items-start gap-2">
                <span aria-hidden className={c.passed ? "text-emerald-600" : c.needsConfirmation ? "text-amber-600" : "text-rose-600"}>
                  {c.passed ? "✓" : c.needsConfirmation ? "!" : "✗"}
                </span>
                <span>
                  {c.label}
                  {c.detail && <span className="block text-xs text-slate-500">{c.detail}</span>}
                </span>
              </li>
            ))}
          </ul>

          {review && (
            <div className="mt-3 space-y-2 rounded-lg bg-amber-50 p-3">
              <label className="flex items-start gap-2 text-sm text-amber-900">
                <input type="checkbox" checked={confirmReview} onChange={(e) => setConfirmReview(e.target.checked)} className="mt-1" />
                Ik heb deze lead handmatig gecontroleerd: het is een zakelijk adres van een rechtspersoon (geen eenmanszaak of
                persoonlijk adres) en mailen is toegestaan.
              </label>
              <input
                className="input"
                placeholder="Wat heb je gecontroleerd? (bijv. KvK: B.V., info@ is algemeen adres)"
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                aria-label="Notitie handmatige controle"
              />
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              className="btn-primary"
              disabled={!canSend || busy !== null}
              onClick={() =>
                confirm(`E-mail nu versturen naar ${outreach.email}?\n\nDit kan niet ongedaan gemaakt worden.`) &&
                run(
                  "send",
                  () => api(`/api/outreach/${outreach.id}/send`, { method: "POST", json: review ? { confirmReview, reviewNote } : {} }),
                  "E-mail verstuurd.",
                )
              }
            >
              {busy === "send" ? "Versturen…" : "Approve & Send"}
            </button>
            {dirty && <span className="text-xs text-amber-700">Sla je wijzigingen eerst op.</span>}
          </div>
        </div>
      )}

      {outreach && ["sent", "bounced", "failed"].includes(outreach.status) && (
        <button
          className="btn-secondary"
          disabled={busy !== null}
          onClick={() => {
            const reason = prompt("Waarom mag dit bedrijf opnieuw een eerste mail krijgen? (wordt vastgelegd)");
            if (reason && reason.trim().length >= 5) {
              run("reactivate", () => api(`/api/companies/${companyId}/reactivate`, { method: "POST", json: { reason } }), "Opnieuw geactiveerd.");
            }
          }}
        >
          Opnieuw activeren
        </button>
      )}

      {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {history.length > 1 && (
        <div className="border-t border-slate-100 pt-3 text-xs text-slate-500">
          <div className="font-medium text-slate-700">Eerdere e-mails</div>
          {history
            .filter((h) => h.id !== outreach?.id)
            .map((h) => (
              <div key={h.id}>
                {h.subject} · {h.status}
                {h.superseded ? " · vervangen" : ""}
                {h.sent_at ? ` · ${new Date(h.sent_at).toLocaleDateString("nl-NL")}` : ""}
              </div>
            ))}
        </div>
      )}
    </section>
  );
}
