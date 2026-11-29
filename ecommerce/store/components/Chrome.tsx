import Link from "next/link";
import { brand } from "@/lib/brand";
import { CartCount } from "./CartProvider";
import { LogoMark } from "./FountainArt";

export function Header() {
  return (
    <>
      <div className="announce">Free U.S. shipping · {brand.returnWindowDays}-day happy-cat guarantee</div>
      <header className="site">
        <div className="wrap">
          <Link href="/" className="logo"><LogoMark />{brand.name}</Link>
          <nav className="main" aria-label="Main">
            <Link href="/products/flow-starter-kit">Shop</Link>
            <Link href="/about">Our story</Link>
            <Link href="/faq">FAQ</Link>
            <Link href="/order-status">Track order</Link>
          </nav>
          <Link href="/cart" className="cart-link"><CartCount /></Link>
        </div>
      </header>
    </>
  );
}

export function Footer() {
  return (
    <footer className="site">
      <div className="wrap cols">
        <div>
          <p style={{ fontWeight: 800, color: "var(--ink)", fontSize: 18, margin: "0 0 6px" }}>{brand.name}</p>
          <p style={{ margin: 0, maxWidth: "34ch" }}>{brand.tagline}</p>
          <p>Questions? <a href={`mailto:${brand.supportEmail}`} style={{ display: "inline" }}>{brand.supportEmail}</a></p>
        </div>
        <div>
          <Link href="/products/flow-starter-kit">Shop</Link>
          <Link href="/about">Our story</Link>
          <Link href="/faq">FAQ</Link>
          <Link href="/contact">Contact</Link>
        </div>
        <div>
          <Link href="/shipping">Shipping</Link>
          <Link href="/returns">Returns</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/order-status">Order status</Link>
        </div>
      </div>
      <div className="wrap" style={{ marginTop: 24, fontSize: 13 }}>© {new Date().getFullYear()} {brand.name}. All rights reserved.</div>
    </footer>
  );
}
