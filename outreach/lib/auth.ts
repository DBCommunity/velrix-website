/**
 * Eenvoudige, veilige single-admin authenticatie.
 * - Wachtwoord komt uit ADMIN_PASSWORD (nooit in code).
 * - Sessiecookie = "<verloopt>.<HMAC-SHA256>" ondertekend met SESSION_SECRET.
 * - Gebruikt alleen Web Crypto, dus werkt zowel in middleware (edge) als in Node.
 */
export const SESSION_COOKIE = "lwo_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 dagen

const encoder = new TextEncoder();

function getSecret(): string | null {
  const secret = process.env.SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Vergelijking in constante tijd (voorkomt timing-aanvallen). */
export function safeEqual(a: string, b: string): boolean {
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  let diff = ab.length ^ bb.length;
  const len = Math.max(ab.length, bb.length);
  for (let i = 0; i < len; i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

export async function createSessionToken(now = Date.now()): Promise<string> {
  const secret = getSecret();
  if (!secret) throw new Error("SESSION_SECRET ontbreekt of is korter dan 32 tekens");
  const exp = Math.floor(now / 1000) + SESSION_TTL_SECONDS;
  return `${exp}.${await hmac(secret, `lwo:${exp}`)}`;
}

export async function verifySessionToken(token: string | undefined | null, now = Date.now()): Promise<boolean> {
  const secret = getSecret();
  if (!secret || !token) return false;
  const [expStr, sig] = token.split(".");
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || !sig || exp * 1000 < now) return false;
  return safeEqual(sig, await hmac(secret, `lwo:${exp}`));
}

export function checkPassword(input: string): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || expected.length < 8) return false;
  return safeEqual(input, expected);
}

export function authConfigured(): boolean {
  return Boolean(getSecret() && process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length >= 8);
}
