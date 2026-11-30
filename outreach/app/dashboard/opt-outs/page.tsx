import type { Metadata } from "next";
import { OptOutManager } from "@/components/OptOutManager";
import { listOptOuts } from "@/database/repositories/optOuts";

export const metadata: Metadata = { title: "Afmeldlijst" };

export default async function OptOutsPage() {
  const optOuts = await listOptOuts();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Afmeldlijst (opt-out)</h1>
        <p className="text-sm text-slate-500">
          Adressen en domeinen op deze lijst worden nooit gemaild. Afmeldingen via de link in een mail komen hier
          vanaf Fase 4 automatisch bij.
        </p>
      </div>
      <OptOutManager optOuts={optOuts} />
    </div>
  );
}
