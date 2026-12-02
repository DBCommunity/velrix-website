"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const LINKS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/dashboard/leads/discover", label: "Lead finder" },
  { href: "/dashboard/outreach", label: "E-mail" },
  { href: "/dashboard/pipeline", label: "Pipeline" },
  { href: "/dashboard/analytics", label: "Analytics" },
  { href: "/dashboard/leads/new", label: "Lead toevoegen" },
  { href: "/dashboard/opt-outs", label: "Afmeldlijst" },
  { href: "/dashboard/settings", label: "Instellingen" },
];

export function Nav() {
  const pathname = usePathname();
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/dashboard" className="flex-1 text-sm font-semibold tracking-tight sm:flex-none">
          Local Website Outreach
        </Link>
        <nav className="order-last -mx-1 flex w-full gap-1 overflow-x-auto sm:order-none sm:mx-0 sm:w-auto sm:flex-1">
          {LINKS.map((l) => {
            const active =
              l.href === "/dashboard"
                ? pathname === "/dashboard" ||
                  (pathname.startsWith("/dashboard/leads/") && !pathname.endsWith("/new") && !pathname.endsWith("/discover"))
                : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={`shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm ${active ? "bg-slate-100 font-medium text-slate-900" : "text-slate-600 hover:text-slate-900"}`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
        <button onClick={logout} className="text-sm text-slate-500 hover:text-slate-900">
          Uitloggen
        </button>
      </div>
    </header>
  );
}
