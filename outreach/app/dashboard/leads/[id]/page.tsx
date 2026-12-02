import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CompanyActions } from "@/components/CompanyActions";
import { ClassificationBadge } from "@/components/ClassificationBadge";
import { CompanyForm } from "@/components/CompanyForm";
import { LeadAnalysis } from "@/components/LeadAnalysis";
import { DealActions } from "@/components/DealActions";
import { OutreachPanel } from "@/components/OutreachPanel";
import { WebsitePanel, type WebsitePanelData } from "@/components/WebsitePanel";
import { getSettings } from "@/database/repositories/settings";
import { complianceFooter } from "@/lib/services/email/compose";
import { getReadiness, unsubscribeUrl } from "@/lib/services/email/outreach.service";
import { assertCanGenerate } from "@/lib/services/website-generator/website-generator.service";
import { ScorePill, StatusBadge } from "@/components/StatusBadge";
import { listActivity } from "@/database/repositories/activity";
import { getCompanyDetail } from "@/database/repositories/companies";
import { formatDateTime, formatEuro, hostOf } from "@/lib/format";
import { WEBSITE_STATUS_LABELS } from "@/lib/statuses";

const DAY_ORDER = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"];

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = await getCompanyDetail((await params).id);
  return { title: detail?.company.business_name ?? "Lead" };
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2 py-1.5 text-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd className="col-span-2 break-words text-slate-900">{children || <span className="text-slate-400">—</span>}</dd>
    </div>
  );
}

export default async function LeadDetailPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const detail = await getCompanyDetail(id);
  if (!detail) notFound();
  const { company, websites, outreach, sales } = detail;
  const activity = await listActivity(id);
  const active = websites.find((w) => w.status !== "archived") as (typeof websites)[number] & Partial<WebsitePanelData> | undefined;
  const activeWebsite: WebsitePanelData | null = active
    ? {
        id: active.id,
        status: active.status,
        preview_url: active.preview_url,
        template: active.template,
        revision_count: active.revision_count,
        repair_attempts: active.repair_attempts,
        model: active.model ?? null,
        input_tokens: active.input_tokens ?? 0,
        output_tokens: active.output_tokens ?? 0,
        generation_ms: active.generation_ms ?? null,
        error: active.error,
        qa_passed: active.qa_passed ?? null,
        published_at: active.published_at,
        qa_report: (active.qa_report as WebsitePanelData["qa_report"]) ?? null,
      }
    : null;
  let blockedReason: string | null = null;
  try {
    await assertCanGenerate(company);
  } catch (err) {
    blockedReason = (err as Error).message;
  }
  if (!blockedReason && company.status === "WEBSITE_GENERATING") blockedReason = "Er wordt al een website gemaakt.";

  const [{ checks: readiness, outreach: activeOutreach }, settings] = await Promise.all([getReadiness(id), getSettings()]);
  const footerPreview = complianceFooter(settings, unsubscribeUrl(activeOutreach?.unsubscribe_token ?? "<persoonlijke-afmeldlink>"));
  const draftBlockedReason =
    !activeWebsite || activeWebsite.status !== "published"
      ? "Maak en publiceer eerst een website (die de kwaliteitscontrole doorstaat)."
      : !company.email
        ? "Geen publiek zakelijk e-mailadres gevonden — deze lead kun je alleen op een andere manier benaderen (bijv. bellen)."
        : company.do_not_contact
          ? "Dit bedrijf staat op de afmeldlijst."
          : null;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard" className="text-sm text-slate-500 hover:text-slate-900">
          ← Terug naar leads
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{company.business_name}</h1>
          <StatusBadge status={company.status} />
          <ScorePill score={company.lead_score} />
          <ClassificationBadge value={company.contact_classification} />
          {company.do_not_contact && (
            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-medium text-rose-700">Niet benaderen</span>
          )}
        </div>
        <p className="text-sm capitalize text-slate-500">
          {[company.category, company.city].filter(Boolean).join(" · ")} · <span className="normal-case">bron: {company.source}</span>
        </p>
      </div>

      {sp.duplicate && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Dit bedrijf bestond al — er is geen dubbele lead aangemaakt.
        </p>
      )}
      {company.status_reason && (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
          <span className="font-medium">Statusreden:</span> {company.status_reason}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="card p-5">
            <h2 className="font-semibold">Overzicht</h2>
            <dl className="mt-3 divide-y divide-slate-100">
              <Row label="Adres">{[company.address, company.postal_code, company.city].filter(Boolean).join(", ")}</Row>
              <Row label="Telefoon">{company.phone}</Row>
              <Row label="E-mail">
                {company.email && (
                  <>
                    {company.email}
                    {company.email_source && (
                      <a href={company.email_source} target="_blank" rel="noopener noreferrer nofollow" className="ml-2 text-xs text-indigo-600 hover:underline">
                        bron: {hostOf(company.email_source)}
                      </a>
                    )}
                  </>
                )}
              </Row>
              <Row label="Website">
                {WEBSITE_STATUS_LABELS[company.website_status]}
                {company.existing_website && (
                  <a href={company.existing_website} target="_blank" rel="noopener noreferrer nofollow" className="ml-2 text-indigo-600 hover:underline">
                    {hostOf(company.existing_website)}
                  </a>
                )}
              </Row>
              <Row label="Websitekwaliteit">{company.website_quality_score !== null ? `${company.website_quality_score}/100` : null}</Row>
              <Row label="Waarom geselecteerd">{company.selection_reason}</Row>
              <Row label="Afstand">{company.distance_km !== null ? `${Number(company.distance_km).toFixed(1)} km` : null}</Row>
              <Row label="Bedrijfsstatus (Google)">{company.business_status}</Row>
              <Row label="Reviews">
                {company.rating ? `${company.rating} ★ (${company.review_count ?? 0} reviews)` : null}
              </Row>
              <Row label="Google Maps">
                {company.google_maps_url && (
                  <a href={company.google_maps_url} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">
                    Openen
                  </a>
                )}
              </Row>
              <Row label="Openingstijden">
                {company.opening_hours && Object.keys(company.opening_hours).length > 0 && (
                  <ul>
                    {Object.entries(company.opening_hours)
                      .sort(([a], [b]) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b))
                      .map(([d, h]) => (
                      <li key={d}>
                        <span className="capitalize">{d}</span>: {h}
                      </li>
                    ))}
                  </ul>
                )}
              </Row>
              <Row label="Goedgekeurd">{company.approved_at ? formatDateTime(company.approved_at) : null}</Row>
              <Row label="Toegevoegd">{formatDateTime(company.created_at)}</Row>
            </dl>
          </section>

          <LeadAnalysis company={company} />

          <WebsitePanel
            companyId={company.id}
            website={activeWebsite}
            canGenerate={!blockedReason}
            blockedReason={blockedReason}
          />

          <OutreachPanel
            key={`${activeOutreach?.id ?? "none"}-${activeOutreach?.status ?? ""}-${activeOutreach?.subject ?? ""}`}
            companyId={company.id}
            outreach={
              activeOutreach
                ? {
                    id: activeOutreach.id,
                    status: activeOutreach.status,
                    email: activeOutreach.email,
                    subject: activeOutreach.subject,
                    body: activeOutreach.body,
                    sent_at: activeOutreach.sent_at,
                    error: activeOutreach.error,
                    provider: activeOutreach.provider,
                    review_note: activeOutreach.review_note,
                    unsubscribed_at: activeOutreach.unsubscribed_at,
                  }
                : null
            }
            checks={readiness}
            footerPreview={footerPreview}
            draftBlockedReason={draftBlockedReason}
            history={outreach.map((o) => ({ id: o.id, subject: o.subject, status: o.status, sent_at: o.sent_at, superseded: o.superseded }))}
          />

          {activeOutreach?.sent_at && (
            <section className="card space-y-3 p-5" data-testid="followup-panel">
              <h2 className="font-semibold">Opvolging</h2>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
                <div><dt className="text-xs text-slate-500">Verstuurd</dt><dd>{formatDateTime(activeOutreach.sent_at)}</dd></div>
                <div><dt className="text-xs text-slate-500">Afgeleverd</dt><dd>{activeOutreach.delivered_at ? formatDateTime(activeOutreach.delivered_at) : "—"}</dd></div>
                <div><dt className="text-xs text-slate-500">Website bekeken</dt><dd>{activeOutreach.clicked ? `${activeOutreach.click_count}× (eerst ${formatDateTime(activeOutreach.clicked_at)})` : "nog niet"}</dd></div>
                <div><dt className="text-xs text-slate-500">Geopend</dt><dd>{settings.track_opens ? (activeOutreach.opened ? "ja" : "nog niet") : "niet gemeten"}</dd></div>
                <div><dt className="text-xs text-slate-500">Reactie</dt><dd>{activeOutreach.replied ? formatDateTime(activeOutreach.replied_at) : "nog niet"}</dd></div>
                <div><dt className="text-xs text-slate-500">Bounce</dt><dd>{activeOutreach.bounced_at ? `ja (${activeOutreach.bounce_type ?? "onbekend"})` : "nee"}</dd></div>
              </dl>
              {activeOutreach.reply_note && <p className="text-sm text-slate-700">Notitie: {activeOutreach.reply_note}</p>}
              <DealActions
                companyId={company.id}
                outreachId={activeOutreach.id}
                status={company.status}
                defaultPriceCents={settings.price_cents}
                maintenanceDefault={
                  settings.maintenance_offer_enabled && settings.maintenance_price_cents
                    ? { amountCents: settings.maintenance_price_cents, interval: settings.maintenance_interval }
                    : null
                }
              />
            </section>
          )}

          {sales.length > 0 && (
            <section className="card p-5 text-sm">
              <h2 className="font-semibold">Verkopen</h2>
              {sales.map((s) => (
                <div key={s.id} className={s.cancelled_at ? "text-slate-400 line-through" : ""}>
                  {s.kind === "website" ? "Website" : "Onderhoud/hosting"} · {formatEuro(s.amount_cents, s.currency)}
                  {s.billing_interval && s.billing_interval !== "once" ? ` per ${s.billing_interval === "month" ? "maand" : "jaar"}` : " eenmalig"} ·{" "}
                  {formatDateTime(s.sold_at)}
                </div>
              ))}
            </section>
          )}

          <section className="card p-5">
            <h2 className="font-semibold">Gegevens bewerken</h2>
            <div className="mt-4">
              <CompanyForm company={company} />
            </div>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="card p-5">
            <CompanyActions key={`${company.status}-${company.approved_at}-${company.do_not_contact}`} company={company} />
          </section>
          <section className="card p-5">
            <h2 className="font-semibold">Activiteit</h2>
            <ol className="mt-3 space-y-3">
              {activity.map((a) => (
                <li key={a.id} className="text-sm">
                  <div className="text-slate-800">{a.message}</div>
                  <div className="text-xs text-slate-400">{formatDateTime(a.created_at)}</div>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
