import { describe, expect, it } from "vitest";
import { FREE_SHIPPING_THRESHOLD_CENTS, STANDARD_SHIPPING_CENTS, shippingOptionFor } from "./shipping.ts";
import { cartRequestSchema, lookupRequestSchema } from "./types.ts";

describe("shipping options", () => {
  it("charges a flat rate below the threshold and nothing at or above it", () => {
    expect(shippingOptionFor(FREE_SHIPPING_THRESHOLD_CENTS - 1).amountCents).toBe(STANDARD_SHIPPING_CENTS);
    expect(shippingOptionFor(FREE_SHIPPING_THRESHOLD_CENTS).amountCents).toBe(0);
    expect(shippingOptionFor(FREE_SHIPPING_THRESHOLD_CENTS).label).toMatch(/Free/);
  });
});

describe("cart request", () => {
  it("accepts ids and whole-number quantities only, and drops any price the browser sends", () => {
    const parsed = cartRequestSchema.parse({ items: [{ variantId: "v1", quantity: 2, priceCents: 1 }] });
    expect(parsed.items[0]).toEqual({ variantId: "v1", quantity: 2 });
    expect(cartRequestSchema.safeParse({ items: [{ variantId: "v1", quantity: 0 }] }).success).toBe(false);
    expect(cartRequestSchema.safeParse({ items: [{ variantId: "v1", quantity: 11 }] }).success).toBe(false);
    expect(cartRequestSchema.safeParse({ items: Array.from({ length: 21 }, (_, i) => ({ variantId: `v${i}`, quantity: 1 })) }).success).toBe(false);
  });
  it("requires an order number and an email for the lookup", () => {
    expect(lookupRequestSchema.safeParse({ orderNumber: "ALP-1001", email: "a@b.test" }).success).toBe(true);
    expect(lookupRequestSchema.safeParse({ orderNumber: "", email: "a@b.test" }).success).toBe(false);
  });
});
