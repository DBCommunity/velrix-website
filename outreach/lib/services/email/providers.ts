/**
 * E-mailproviders.
 * - ResendProvider: verstuurt via https://resend.com (eigen domein, SPF/DKIM/DMARC).
 * - DemoEmailProvider: DEMO_MODE — verstuurt NIETS, logt alleen.
 * Elke verzending krijgt een idempotency key (= outreach-id), zodat een herhaalde
 * aanroep na een time-out nooit een tweede mail oplevert.
 */
import { ConfigError } from "@/lib/env";
import { logger } from "@/lib/logger";
import { parseRetryAfter } from "../util/retry";

export interface EmailMessage {
  from: string;
  to: string;
  replyTo: string | null;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
  idempotencyKey: string;
  tags: Record<string, string>;
}

export class EmailSendError extends Error {
  constructor(
    message: string,
    /** true = later opnieuw proberen kan helpen (rate limit, storing). */
    public retryable: boolean,
    public status?: number,
  ) {
    super(message);
    this.name = "EmailSendError";
  }
}

export interface EmailProvider {
  readonly name: "resend" | "demo" | "test";
  send(msg: EmailMessage): Promise<{ id: string }>;
}

export class ResendProvider implements EmailProvider {
  readonly name = "resend" as const;
  private apiKey: string;
  private fetchFn: typeof fetch;

  constructor(opts: { apiKey?: string; fetch?: typeof fetch } = {}) {
    const key = opts.apiKey ?? process.env.RESEND_API_KEY;
    if (!key) throw new ConfigError("RESEND_API_KEY ontbreekt. Zie README → Fase 4 setup (of gebruik DEMO_MODE=true).");
    this.apiKey = key;
    this.fetchFn = opts.fetch ?? fetch;
  }

  async send(msg: EmailMessage): Promise<{ id: string }> {
    let res: Response;
    try {
      res = await this.fetchFn("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": msg.idempotencyKey,
        },
        body: JSON.stringify({
          from: msg.from,
          to: [msg.to],
          reply_to: msg.replyTo ?? undefined,
          subject: msg.subject,
          text: msg.text,
          html: msg.html,
          headers: msg.headers,
          tags: Object.entries(msg.tags).map(([name, value]) => ({ name, value: value.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 256) })),
        }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      throw new EmailSendError(`Resend niet bereikbaar: ${(err as Error).message}`, true);
    }
    let data: { id?: string; message?: string; name?: string } = {};
    try {
      data = await res.json();
    } catch {
      /* geen JSON */
    }
    if (res.ok && data.id) return { id: data.id };
    const detail = data.message ?? res.statusText;
    if (res.status === 429 || res.status >= 500) {
      const wait = parseRetryAfter(res.headers.get("retry-after"));
      throw new EmailSendError(`Resend ${res.status}: ${detail}${wait ? ` (probeer over ${Math.ceil(wait / 1000)}s opnieuw)` : ""}`, true, res.status);
    }
    if (res.status === 401 || res.status === 403) {
      throw new EmailSendError(`Resend ${res.status}: ${detail}. Controleer RESEND_API_KEY en of het afzenderdomein geverifieerd is.`, false, res.status);
    }
    throw new EmailSendError(`Resend ${res.status}: ${detail}`, false, res.status);
  }
}

/** DEMO_MODE: verstuurt niets. */
export class DemoEmailProvider implements EmailProvider {
  readonly name = "demo" as const;
  async send(msg: EmailMessage): Promise<{ id: string }> {
    logger.info("DEMO: e-mail NIET verstuurd (DEMO_MODE)", { to: msg.to, subject: msg.subject });
    return { id: `demo-${msg.idempotencyKey}` };
  }
}
