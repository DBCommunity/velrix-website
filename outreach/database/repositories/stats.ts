import { queryOne } from "@/lib/db";

export interface DashboardStats {
  companies_found: number;
  total_leads: number;
  no_website: number;
  skipped_existing_website: number;
  needs_review: number;
  total_websites: number;
  websites_generated: number;
  emails_sent: number;
  emails_opened: number;
  link_clicks: number;
  replies: number;
  sales: number;
  revenue_cents: number;
  mrr_cents: number;
  open_rate: number | null;
  click_rate: number | null;
  response_rate: number | null;
  conversion_rate: number | null;
}

function rate(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}

/** Alle dashboard-cijfers in één query. */
export async function getDashboardStats(): Promise<DashboardStats> {
  const row = await queryOne<Record<string, string>>(`
    select
      (select count(*) from companies)                                                 as companies_found,
      (select count(*) from companies where status <> 'SKIPPED')                       as total_leads,
      (select count(*) from companies where website_status = 'none')                   as no_website,
      (select count(*) from companies where status = 'SKIPPED' and website_status = 'professional') as skipped_existing_website,
      (select count(*) from companies where status = 'NEEDS_REVIEW')                   as needs_review,
      (select count(*) from websites where status <> 'archived')                       as total_websites,
      (select count(*) from websites where status in ('ready','published'))            as websites_generated,
      (select count(*) from outreach where sent_at is not null)                        as emails_sent,
      (select count(*) from outreach where sent_at is not null and opened)             as emails_opened,
      (select count(*) from outreach where sent_at is not null and clicked)            as link_clicks,
      (select count(*) from outreach where sent_at is not null and replied)            as replies,
      (select count(*) from sales where kind = 'website' and cancelled_at is null)     as sales,
      (select coalesce(sum(amount_cents), 0) from sales where cancelled_at is null and billing_interval = 'once') as revenue_cents,
      (select coalesce(sum(case billing_interval when 'month' then amount_cents else amount_cents / 12 end), 0)
         from sales where cancelled_at is null and billing_interval <> 'once') as mrr_cents
  `);
  const n = (k: string) => Number(row?.[k] ?? 0);
  const sent = n("emails_sent");
  return {
    companies_found: n("companies_found"),
    total_leads: n("total_leads"),
    no_website: n("no_website"),
    skipped_existing_website: n("skipped_existing_website"),
    needs_review: n("needs_review"),
    total_websites: n("total_websites"),
    websites_generated: n("websites_generated"),
    emails_sent: sent,
    emails_opened: n("emails_opened"),
    link_clicks: n("link_clicks"),
    replies: n("replies"),
    sales: n("sales"),
    revenue_cents: n("revenue_cents"),
    mrr_cents: n("mrr_cents"),
    open_rate: rate(n("emails_opened"), sent),
    click_rate: rate(n("link_clicks"), sent),
    response_rate: rate(n("replies"), sent),
    conversion_rate: rate(n("sales"), sent),
  };
}
