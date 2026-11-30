/**
 * DEMO_MODE=true → de lead finder gebruikt een nep-dataset (gemarkeerd met [DEMO])
 * in plaats van Google Places. Bij DEMO_MODE=false (of niet gezet) kan demo-data
 * NOOIT in de database terechtkomen; de import weigert dat hard.
 */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "true";
}

export const DEMO_PREFIX = "[DEMO]";
export const DEMO_SOURCE = "demo";

export function assertNotDemoData(lead: { business_name: string; source?: string }): void {
  if (isDemoMode()) return;
  if (lead.business_name.startsWith(DEMO_PREFIX) || lead.source === DEMO_SOURCE) {
    throw new Error("Demo-data mag niet geïmporteerd worden wanneer DEMO_MODE niet 'true' is.");
  }
}
