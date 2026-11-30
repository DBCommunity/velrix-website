import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-xl font-semibold">Niet gevonden</h1>
      <Link href="/dashboard" className="text-sm text-indigo-600 hover:underline">
        Naar het dashboard
      </Link>
    </main>
  );
}
