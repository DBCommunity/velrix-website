import type { Metadata, Viewport } from "next";
import "./globals.css";
import { brand } from "@/lib/brand";
import { CartProvider } from "@/components/CartProvider";
import { Footer, Header } from "@/components/Chrome";

export const metadata: Metadata = {
  metadataBase: new URL(brand.url),
  title: { default: `${brand.name} — Cordless Cat Water Fountain`, template: `%s · ${brand.name}` },
  description: "A cordless, battery-powered cat water fountain you can place anywhere. Fresh, filtered, flowing water — no cord attached.",
  openGraph: { siteName: brand.name, type: "website" },
  icons: { icon: "/icon.svg" },
};
export const viewport: Viewport = { themeColor: "#fbf8f3", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main" className="skip">Skip to content</a>
        <CartProvider>
          <Header />
          <main id="main">{children}</main>
          <Footer />
        </CartProvider>
      </body>
    </html>
  );
}
