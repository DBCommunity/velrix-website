import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Outreach Dashboard", template: "%s · Outreach Dashboard" },
  description: "Lokale bedrijven vinden, demo-websites maken en outreach beheren.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl">
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
