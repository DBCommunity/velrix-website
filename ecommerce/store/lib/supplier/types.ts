export type SupplierOrderInput = {
  orderNumber: string;
  customer: { name: string; email: string; phone?: string };
  address: { line1: string; line2?: string; city: string; state: string; postalCode: string; country: string };
  items: { sku: string; supplierVariantId?: string; qty: number }[];
};

export type SupplierResult =
  | { status: "forwarded"; supplierOrderId: string }
  | { status: "needs_review"; reason: string };

export interface Supplier {
  name: string;
  createOrder(input: SupplierOrderInput): Promise<SupplierResult>;
  getTracking?(supplierOrderId: string): Promise<{ carrier?: string; trackingNumber?: string } | null>;
}
