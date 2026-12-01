import type { Metadata } from "next";
import { findByUnsubscribeToken } from "@/database/repositories/outreach";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Afmelden", robots: { index: false, follow: false } };

type Props = { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> };

/** Publieke afmeldpagina uit de link onderaan elke verkoopmail. */
export default async function UnsubscribePage({ params, searchParams }: Props) {
  const { token } = await params;
  const sp = await searchParams;
  const outreach = await findByUnsubscribeToken(token).catch(() => null);

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="card w-full max-w-md p-8 text-center">
        {!outreach || sp.invalid ? (
          <>
            <h1 className="text-xl font-semibold">Link niet geldig</h1>
            <p className="mt-2 text-sm text-slate-600">
              Deze afmeldlink bestaat niet (meer). Antwoord gerust op de e-mail met &quot;afmelden&quot;; dan zorgen we dat je
              niets meer ontvangt.
            </p>
          </>
        ) : sp.done || outreach.unsubscribed_at ? (
          <>
            <h1 className="text-xl font-semibold">Je bent afgemeld</h1>
            <p className="mt-2 text-sm text-slate-600">
              {outreach.email} ontvangt geen e-mails meer van ons. Excuses voor het ongemak.
            </p>
          </>
        ) : (
          <>
            <h1 className="text-xl font-semibold">Afmelden</h1>
            <p className="mt-2 text-sm text-slate-600">
              Wil je dat <strong>{outreach.email}</strong> ({outreach.business_name}) geen e-mails meer van ons ontvangt?
            </p>
            <form method="post" action={`/api/unsubscribe/${token}`} className="mt-6">
              <button type="submit" className="btn-primary w-full">
                Ja, afmelden
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
