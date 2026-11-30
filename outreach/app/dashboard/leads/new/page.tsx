import type { Metadata } from "next";
import { CompanyForm } from "@/components/CompanyForm";

export const metadata: Metadata = { title: "Lead toevoegen" };

export default function NewLeadPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Lead handmatig toevoegen</h1>
        <p className="text-sm text-slate-500">
          Gebruik alleen publiek beschikbare, zakelijke gegevens. Dubbele bedrijven (zelfde naam + postcode/plaats)
          worden automatisch herkend.
        </p>
      </div>
      <div className="card p-6">
        <CompanyForm />
      </div>
    </div>
  );
}
