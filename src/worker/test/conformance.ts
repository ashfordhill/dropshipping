import { expect, it } from "vitest";
import type { PlaceOrderRequest, VendorAdapter } from "../fulfillment/adapters/types";

// The shared conformance suite (OF-03): what any adapter must do. Every adapter runs this same function.

export const baseRequest: PlaceOrderRequest = {
  idempotencyKey: "k",
  orderNumber: "SIM-1",
  attempt: 1,
  item: { sku: "SIM-A", vendorSku: "SIM-A", title: "T", variantTitle: "V", quantity: 1 },
  shipTo: { name: "N", line1: "1 Way", city: "C", state: "IL", postalCode: "62701", country: "US" },
  offer: { id: "o", vendorId: "v", costCents: 500, currency: "USD", config: {} },
};

export function conformance(label: string, make: () => VendorAdapter, request: PlaceOrderRequest = baseRequest) {
  it(`${label} answers placeOrder with one of the three allowed shapes, and does so again for the same request`, async () => {
    const adapter = make();
    expect(["mock", "assisted", "api", "web"]).toContain(adapter.kind);
    for (const attempt of [1, 2]) {
      const result = await adapter.placeOrder({ ...request, attempt });
      if (result.status === "placed") {
        expect(result.vendorOrderRef.length).toBeGreaterThan(0);
        expect(Number.isInteger(result.costCents)).toBe(true);
        expect(result.currency).toBe("USD");
      } else if (result.status === "rejected") {
        expect(["out_of_stock", "price_changed", "address_invalid", "other"]).toContain(result.reason);
      } else {
        expect(result.task.title.length).toBeGreaterThan(0);
      }
      expect(await adapter.placeOrder({ ...request, attempt })).toEqual(result);
    }
  });
}
