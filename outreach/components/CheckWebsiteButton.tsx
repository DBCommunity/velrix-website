"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "./api";

export function CheckWebsiteButton({ id, hasWebsite }: { id: string; hasWebsite: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button
        className="btn-secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api(`/api/leads/${id}/check-website`, { method: "POST" });
            router.refresh();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Controleren…" : hasWebsite ? "Website (opnieuw) controleren" : "Opnieuw scoren"}
      </button>
      {error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
    </div>
  );
}
