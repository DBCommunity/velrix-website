"use client";

export default function DashboardError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card mx-auto max-w-xl p-6">
      <h2 className="font-semibold text-rose-700">Er ging iets mis</h2>
      <p className="mt-2 text-sm text-slate-600">
        {error.message.includes("DATABASE_URL")
          ? "De database is niet geconfigureerd. Zet DATABASE_URL in .env.local en draai npm run db:migrate."
          : "De gegevens konden niet geladen worden. Controleer of de database bereikbaar is en bekijk de server-logs."}
      </p>
      <button onClick={reset} className="btn-secondary mt-4">
        Opnieuw proberen
      </button>
    </div>
  );
}
