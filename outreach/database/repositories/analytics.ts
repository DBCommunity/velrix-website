import { query, queryOne } from "@/lib/db";

export interface FunnelStage {
  key: string;
  label: string;
  count: number;
}

export interface CategoryRow {
  category: string;
  leads: number;
  sent: number;
  clicked: number;
  replied: number;
  sold: number;
  revenue_cents: number;
}

export interface WeekRow {
  week: string; // maandag van de week (YYYY-MM-DD)
  sent: number;
  clicked: number;
  replied: number;
  sold: number;
  revenue_cents: number;
}

export interface Analytics {
  funnel: FunnelStage[];
  rates: { open: number | null; click: number | null; response: number | null; conversion: number | null };
  revenue: { oneOffCents: number; mrrCents: number; websiteSales: number; salesOutsideEmail: number; maintenanceContracts: number; avgSaleCents: number | null };
  priceCents: number;
  trackOpens: boolean;
  emailHealth: { sent: number; delivered: number; bounced: number; complained: number; unsubscribed: number; botClicksFiltered: number };
  costs: { placesRequests: number; placesUsd: number; aiInputTokens: number; aiOutputTokens: number; aiUsd: number; generations: number };
  byCategory: CategoryRow[];
  weekly: WeekRow[];
}

const rate = (a: number, b: number) => (b > 0 ? a / b : null);

/** Claude Opus 5.5: $4 / $20 per miljoen input/output-tokens (schatting voor het dashboard). */
const AI_INPUT_USD_PER_M = 4;
const AI_OUTPUT_USD_PER_M = 20;

export async function getAnalytics(): Promise<Analytics> {
  const t = await queryOne<Record<string, string>>(`
    select
      (select count(*) from companies)                                                                  as found,
      (select count(*) from companies where website_status in ('none','broken','outdated','social_only')) as opportunity,
      (select count(*) from companies where approved_at is not null)                                     as approved,
      (select count(*) from websites where status = 'published')                                         as websites,
      (select count(*) from outreach where sent_at is not null)                                          as sent,
      (select count(*) from outreach where sent_at is not null and opened)                               as opened,
      (select count(*) from outreach where sent_at is not null and clicked)                              as clicked,
      (select count(*) from outreach where sent_at is not null and replied)                              as replied,
      (select count(*) from outreach where delivered_at is not null)                                     as delivered,
      (select count(*) from outreach where bounced_at is not null)                                       as bounced,
      (select count(*) from outreach where complained_at is not null)                                    as complained,
      (select count(*) from outreach where unsubscribed_at is not null)                                  as unsubscribed,
      (select count(*) from email_events where type = 'clicked' and suspected_bot)                       as bot_clicks,
      (select count(distinct company_id) from sales where kind = 'website' and cancelled_at is null)     as sold,
      (select count(distinct s.company_id) from sales s
         where s.kind = 'website' and s.cancelled_at is null
           and exists (select 1 from outreach o where o.company_id = s.company_id and o.sent_at is not null)) as sold_via_email,
      (select coalesce(sum(amount_cents),0) from sales where cancelled_at is null and billing_interval = 'once') as one_off,
      (select coalesce(sum(case billing_interval when 'month' then amount_cents when 'year' then amount_cents / 12.0 end),0)
         from sales where cancelled_at is null and billing_interval <> 'once')                          as mrr,
      (select count(*) from sales where cancelled_at is null and kind = 'maintenance')                   as maintenance,
      (select coalesce(sum(places_requests),0) from discovery_runs where not demo)                      as places_requests,
      (select coalesce(sum(input_tokens),0) from generation_events where generator = 'anthropic')       as ai_in,
      (select coalesce(sum(output_tokens),0) from generation_events where generator = 'anthropic')      as ai_out,
      (select count(*) from generation_events)                                                           as generations,
      (select price_cents from settings where id = true)                                                 as price,
      (select places_cost_per_1000_usd from settings where id = true)                                    as places_price,
      (select track_opens from settings where id = true)::int                                            as track_opens
  `);
  const n = (k: string) => Number(t?.[k] ?? 0);

  const funnel: FunnelStage[] = [
    { key: "found", label: "Gevonden", count: n("found") },
    { key: "opportunity", label: "Geen of slechte website", count: n("opportunity") },
    { key: "approved", label: "Goedgekeurd", count: n("approved") },
    { key: "websites", label: "Website gepubliceerd", count: n("websites") },
    { key: "sent", label: "E-mail verstuurd", count: n("sent") },
    { key: "clicked", label: "Link geklikt", count: n("clicked") },
    { key: "replied", label: "Gereageerd", count: n("replied") },
    { key: "sold", label: "Verkocht", count: n("sold_via_email") },
  ];

  const byCategory = await query<CategoryRow>(`
    with per as (
      select c.id, coalesce(c.category, 'onbekend') as category, c.status,
             coalesce(bool_or(o.sent_at is not null), false) as sent,
             coalesce(bool_or(o.clicked), false) as clicked,
             coalesce(bool_or(o.replied), false) as replied
        from companies c
        left join outreach o on o.company_id = c.id and o.superseded = false
       group by c.id
    ), s as (
      select company_id,
             sum(amount_cents) filter (where billing_interval = 'once') as rev,
             bool_or(kind = 'website') as sold
        from sales where cancelled_at is null group by company_id
    )
    select per.category,
           count(*)::int as leads,
           count(*) filter (where per.sent)::int as sent,
           count(*) filter (where per.clicked)::int as clicked,
           count(*) filter (where per.replied)::int as replied,
           count(*) filter (where s.sold)::int as sold,
           coalesce(sum(s.rev), 0)::int as revenue_cents
      from per left join s on s.company_id = per.id
     where per.status <> 'SKIPPED' or per.sent
     group by per.category
     order by sent desc, leads desc
     limit 30`);

  const weekly = await query<WeekRow>(`
    with weeks as (
      select generate_series(date_trunc('week', now() - interval '11 weeks'), date_trunc('week', now()), interval '1 week') as wk
    )
    select to_char(w.wk, 'YYYY-MM-DD') as week,
           (select count(*) from outreach where sent_at >= w.wk and sent_at < w.wk + interval '1 week')::int as sent,
           (select count(*) from outreach where clicked_at >= w.wk and clicked_at < w.wk + interval '1 week')::int as clicked,
           (select count(*) from outreach where replied_at >= w.wk and replied_at < w.wk + interval '1 week')::int as replied,
           (select count(*) from sales where kind = 'website' and cancelled_at is null and sold_at >= w.wk and sold_at < w.wk + interval '1 week')::int as sold,
           (select coalesce(sum(amount_cents),0) from sales where billing_interval = 'once' and cancelled_at is null and sold_at >= w.wk and sold_at < w.wk + interval '1 week')::int as revenue_cents
      from weeks w
     order by w.wk desc`);

  const sent = n("sent");
  const placesUsd = (n("places_requests") * Number(t?.places_price ?? 35)) / 1000;
  const aiUsd = (n("ai_in") * AI_INPUT_USD_PER_M + n("ai_out") * AI_OUTPUT_USD_PER_M) / 1_000_000;

  return {
    funnel,
    rates: {
      open: rate(n("opened"), sent),
      click: rate(n("clicked"), sent),
      response: rate(n("replied"), sent),
      conversion: rate(n("sold_via_email"), sent),
    },
    revenue: {
      oneOffCents: n("one_off"),
      mrrCents: Math.round(n("mrr")),
      websiteSales: n("sold"),
      salesOutsideEmail: n("sold") - n("sold_via_email"),
      maintenanceContracts: n("maintenance"),
      avgSaleCents: n("sold") ? Math.round(n("one_off") / n("sold")) : null,
    },
    priceCents: n("price"),
    trackOpens: n("track_opens") === 1,
    emailHealth: {
      sent,
      delivered: n("delivered"),
      bounced: n("bounced"),
      complained: n("complained"),
      unsubscribed: n("unsubscribed"),
      botClicksFiltered: n("bot_clicks"),
    },
    costs: {
      placesRequests: n("places_requests"),
      placesUsd,
      aiInputTokens: n("ai_in"),
      aiOutputTokens: n("ai_out"),
      aiUsd,
      generations: n("generations"),
    },
    byCategory,
    weekly,
  };
}

export interface PipelineCard {
  company_id: string;
  business_name: string;
  category: string | null;
  city: string | null;
  status: string;
  lead_score: number | null;
  preview_url: string | null;
  outreach_id: string | null;
  sent_at: string | null;
  clicked: boolean | null;
  click_count: number | null;
  replied: boolean | null;
  outreach_status: string | null;
  sale_cents: number | null;
  mrr_cents: number | null;
  do_not_contact: boolean;
}

export async function listPipeline(): Promise<PipelineCard[]> {
  return query<PipelineCard>(`
    select c.id as company_id, c.business_name, c.category, c.city, c.status, c.lead_score, c.do_not_contact,
           w.preview_url, o.id as outreach_id, o.sent_at, o.clicked, o.click_count, o.replied, o.status as outreach_status,
           (select sum(amount_cents) from sales s where s.company_id = c.id and s.cancelled_at is null and s.billing_interval = 'once')::int as sale_cents,
           (select sum(case billing_interval when 'month' then amount_cents else amount_cents / 12 end) from sales s
             where s.company_id = c.id and s.cancelled_at is null and s.billing_interval <> 'once')::int as mrr_cents
      from companies c
      left join lateral (select preview_url from websites where company_id = c.id and status = 'published' limit 1) w on true
      left join lateral (
        select * from outreach where company_id = c.id and kind = 'initial' and superseded = false and status <> 'cancelled'
        order by created_at desc limit 1) o on true
     where c.status in ('WEBSITE_READY','EMAIL_READY','EMAIL_SENT','OPENED','CLICKED','REPLIED','INTERESTED','SOLD','REJECTED')
     order by c.updated_at desc
     limit 500`);
}
