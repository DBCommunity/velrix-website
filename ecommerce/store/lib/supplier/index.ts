import { cjSupplier } from "./cj";
import { manualSupplier } from "./manual";
import type { Supplier } from "./types";

export function getSupplier(): Supplier {
  return process.env.SUPPLIER_MODE === "cj" && process.env.CJ_API_KEY ? cjSupplier : manualSupplier;
}
export const autoForwardLimitCents = () => Number(process.env.SUPPLIER_AUTO_LIMIT_CENTS ?? 15000);
export type { SupplierOrderInput } from "./types";
