/**
 * Centrale toegang tot environment variables. Geen enkele secret staat in code;
 * alles komt uit process.env (.env.local lokaal, Vercel env vars in productie).
 */
export class ConfigError extends Error {}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    throw new ConfigError(
      `Environment variable ${name} ontbreekt. Zie .env.example en README.md.`,
    );
  }
  return value;
}

export function optionalEnv(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() !== "" ? value : undefined;
}

export function appBaseUrl(): string {
  return (optionalEnv("APP_BASE_URL") ?? "http://localhost:3000").replace(/\/+$/, "");
}
