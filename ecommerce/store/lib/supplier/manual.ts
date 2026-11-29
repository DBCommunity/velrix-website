import type { Supplier } from "./types";

// Default: nothing is sent anywhere. Orders wait in the dashboard until approved/forwarded.
export const manualSupplier: Supplier = {
  name: "manual",
  async createOrder() {
    return { status: "needs_review", reason: "Supplier mode is manual — awaiting review." };
  },
};
