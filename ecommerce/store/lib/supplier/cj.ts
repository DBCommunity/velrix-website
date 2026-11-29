import type { Supplier, SupplierOrderInput } from "./types";

// CJdropshipping API 2.0 adapter.
// VERIFY against https://developers.cjdropshipping.com before going live: endpoints and field names
// are taken from the public docs as known at build time and must be tested with a sandbox order.
const BASE = "https://developers.cjdropshipping.com/api2.0/v1";

let token: { value: string; expires: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && token.expires > Date.now()) return token.value;
  const apiKey = process.env.CJ_API_KEY;
  if (!apiKey) throw new Error("CJ_API_KEY not set");
  const res = await fetch(`${BASE}/authentication/getAccessToken`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey }),
  });
  const json = await res.json();
  if (!json?.data?.accessToken) throw new Error(`CJ auth failed: ${json?.message ?? res.status}`);
  token = { value: json.data.accessToken, expires: Date.now() + 1000 * 60 * 60 * 24 * 7 };
  return token.value;
}

export const cjSupplier: Supplier = {
  name: "cj",
  async createOrder(input: SupplierOrderInput) {
    const missing = input.items.filter((i) => !i.supplierVariantId);
    if (missing.length) {
      return { status: "needs_review", reason: `No CJ variant mapped for: ${missing.map((m) => m.sku).join(", ")}` };
    }
    const res = await fetch(`${BASE}/shopping/order/createOrderV2`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "CJ-Access-Token": await accessToken() },
      body: JSON.stringify({
        orderNumber: input.orderNumber,
        shippingCountryCode: input.address.country,
        shippingProvince: input.address.state,
        shippingCity: input.address.city,
        shippingZip: input.address.postalCode,
        shippingAddress: input.address.line1,
        shippingAddress2: input.address.line2 ?? "",
        shippingCustomerName: input.customer.name,
        shippingPhone: input.customer.phone ?? "",
        email: input.customer.email,
        fromCountryCode: "US", // ship from U.S. warehouse only (duties/delivery time)
        products: input.items.map((i) => ({ vid: i.supplierVariantId, quantity: i.qty })),
      }),
    });
    const json = await res.json();
    const id = json?.data?.orderId ?? json?.data?.orderNum;
    if (!res.ok || !json?.result || !id) {
      return { status: "needs_review", reason: `CJ rejected order: ${json?.message ?? res.status}` };
    }
    return { status: "forwarded", supplierOrderId: String(id) };
  },
};
