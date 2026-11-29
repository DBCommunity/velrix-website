"use client";
import { useEffect } from "react";
import { useCart } from "@/components/CartProvider";

export function ClearCart() {
  const { clear } = useCart();
  useEffect(() => {
    // Child effects run before the provider's load effect, so remove storage first.
    try { localStorage.removeItem("pw_cart_v1"); } catch {}
    clear();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
