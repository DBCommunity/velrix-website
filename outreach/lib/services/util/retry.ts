import { logger } from "@/lib/logger";

/** HTTP-fout van een externe API, met status en (optioneel) Retry-After. */
export class ExternalApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public retryAfterMs?: number,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ExternalApiError";
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface RetryOptions {
  retries?: number; // aantal extra pogingen (default 3)
  baseDelayMs?: number; // eerste wachttijd (default 500ms)
  maxDelayMs?: number; // plafond per wachttijd (default 15s)
  label?: string;
  shouldRetry?: (err: unknown) => boolean;
  /** Te injecteren in tests om niet echt te wachten. */
  sleepFn?: (ms: number) => Promise<void>;
}

/** Standaard: opnieuw proberen bij 429 (rate limit), 5xx en netwerkfouten. Nooit bij 4xx-configuratiefouten. */
export function isRetryable(err: unknown): boolean {
  if (err instanceof ExternalApiError) return err.status === 429 || err.status >= 500;
  if (err instanceof Error) {
    return /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|network/i.test(
      `${err.message} ${(err as { cause?: { code?: string } }).cause?.code ?? ""}`,
    );
  }
  return false;
}

/**
 * Voert fn uit met exponential backoff + jitter:
 * wachttijd = min(max, base * 2^poging) ± 20%, of de Retry-After van de API.
 */
export async function withRetry<T>(fn: (attempt: number) => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const retries = opts.retries ?? 3;
  const base = opts.baseDelayMs ?? 500;
  const max = opts.maxDelayMs ?? 15_000;
  const shouldRetry = opts.shouldRetry ?? isRetryable;
  const wait = opts.sleepFn ?? sleep;

  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      if (attempt >= retries || !shouldRetry(err)) throw err;
      const backoff = Math.min(max, base * 2 ** attempt);
      const jittered = backoff * (0.8 + Math.random() * 0.4);
      const delay =
        err instanceof ExternalApiError && err.retryAfterMs ? Math.min(max, err.retryAfterMs) : jittered;
      logger.warn("Externe aanroep mislukt, nieuwe poging", {
        label: opts.label,
        attempt: attempt + 1,
        delayMs: Math.round(delay),
        error: (err as Error).message,
      });
      await wait(delay);
    }
  }
}

export function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const secs = Number(header);
  if (Number.isFinite(secs)) return secs * 1000;
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}
