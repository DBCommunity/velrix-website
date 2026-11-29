// Single source of truth for brand details. Rename the brand here only.
export const brand = {
  name: "Purrwell",
  tagline: "Fresh, flowing water. No cord attached.",
  supportEmail: "hello@purrwell.com",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  shipping: {
    processingDays: "1–2 business days",
    deliveryDays: "3–7 business days",
    shipsFrom: "our U.S. fulfillment partners",
  },
  returnWindowDays: 30,
} as const;
