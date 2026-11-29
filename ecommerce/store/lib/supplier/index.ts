import { cjSupplier } from "./cj";
import { manualSupplier } from "./manual";
import type { Supplier } from "./types";

// Auto-forward to CJ as soon as a CJ key is configured. Set SUPPLIER_MODE=manual to pause forwarding.
export function getSupplier(): Supplier {
  if (process.env.SUPPLIER_MODE === "manual") return manualSupplier;
  return process.env.CJ_API_KEY ? cjSupplier : manualSupplier;
}
export const autoForwardLimitCents = () => Number(process.env.SUPPLIER_AUTO_LIMIT_CENTS ?? 15000);
export type { SupplierOrderInput } from "./types";
