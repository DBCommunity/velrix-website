import type { Metadata } from "next";
import { SettingsForm } from "@/components/SettingsForm";
import { getSettings } from "@/database/repositories/settings";

export const metadata: Metadata = { title: "Instellingen" };

export default async function SettingsPage() {
  const settings = await getSettings();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Instellingen</h1>
      <SettingsForm settings={settings} />
    </div>
  );
}
