import { describe, expect, it } from "vitest";
import { computeMargin, landedCostCents } from "./margin.ts";

// The worked example in BUILD_PLAN Section 1 and the worksheet in BUSINESS_NOTES Section 3.
const single = { priceCents: 3999, supplierCostCents: 600, agentFeeCents: 100, shippingCents: 1000, packagingCents: 50 };
const bundle = { priceCents: 6499, supplierCostCents: 1200, agentFeeCents: 200, shippingCents: 1300, packagingCents: 50 };

describe("margin calculator (SR-02)", () => {
  it("matches the single item column of the worksheet", () => {
    const m = computeMargin(single);
    expect(m.landedCostCents).toBe(1750);
    expect(m.paymentFeesCents).toBe(146);
    expect(m.refundReserveCents).toBe(160);
    expect(m.contributionCents).toBe(1943);
    expect(m.breakEvenRoas).toBe(2.06);
    expect(m.warnings).toEqual([]);
  });

  it("matches the two-item bundle column of the worksheet", () => {
    const m = computeMargin(bundle);
    expect(m.landedCostCents).toBe(2750);
    expect(m.paymentFeesCents).toBe(218);
    expect(m.refundReserveCents).toBe(260);
    expect(m.contributionCents).toBe(3271);
    expect(m.breakEvenRoas).toBe(1.99);
  });

  it.each([
    [1500, 443, 1771],
    [2500, -557, 771],
    [3500, -1557, -229],
  ])("profit per order at a $%i CAC (cents) is %i for one item and %i for the bundle", (cac, one, two) => {
    expect(computeMargin({ ...single, cacCents: cac }).profitPerOrderCents).toBe(one);
    expect(computeMargin({ ...bundle, cacCents: cac }).profitPerOrderCents).toBe(two);
  });

  it("finds the lowest price that does not lose money", () => {
    const m = computeMargin(single);
    const at = (price: number) => computeMargin({ ...single, priceCents: price }).contributionCents;
    expect(m.breakEvenPriceCents).not.toBeNull();
    const p = m.breakEvenPriceCents as number;
    expect(at(p)).toBeGreaterThanOrEqual(0);
    expect(at(p - 1)).toBeLessThan(0);
  });

  it("break-even price holds across many cost levels", () => {
    for (let cost = 0; cost <= 5000; cost += 137) {
      const input = { priceCents: 1, supplierCostCents: cost, shippingCents: 211 };
      const p = computeMargin(input).breakEvenPriceCents as number;
      expect(computeMargin({ ...input, priceCents: p }).contributionCents).toBeGreaterThanOrEqual(0);
      expect(computeMargin({ ...input, priceCents: p - 1 }).contributionCents).toBeLessThan(0);
    }
  });

  it("warns and gives no ROAS when a sale loses money", () => {
    const m = computeMargin({ ...single, priceCents: 1800 });
    expect(m.contributionCents).toBeLessThan(0);
    expect(m.breakEvenRoas).toBeNull();
    expect(m.warnings.map((w) => w.code)).toEqual(["loses_money"]);
    expect(m.warnings[0]?.level).toBe("error");
  });

  it("warns about a thin margin, a low contribution and a high ROAS", () => {
    const m = computeMargin({ ...single, priceCents: 2700 });
    expect(m.contributionCents).toBe(2700 - 1750 - (78 + 30) - 108);
    expect(m.warnings.map((w) => w.code)).toEqual(["thin_margin", "low_contribution", "high_roas"]);
  });

  it("warns when the ad cost per purchase eats the contribution", () => {
    const m = computeMargin({ ...single, cacCents: 2500 });
    expect(m.warnings.map((w) => w.code)).toEqual(["loses_at_cac"]);
  });

  it("asks for a price when there is none", () => {
    const m = computeMargin({ priceCents: 0, supplierCostCents: 0 });
    expect(m.warnings.map((w) => w.code)).toEqual(["no_price"]);
    expect(m.contributionBps).toBeNull();
    expect(Object.is(m.contributionCents, 0)).toBe(true);
  });

  it("takes custom rates and duty when the line is not DDP", () => {
    expect(landedCostCents({ supplierCostCents: 600, dutyCents: 250 })).toBe(850);
    const m = computeMargin({ priceCents: 5000, supplierCostCents: 1000, paymentFeeBps: 350, paymentFeeFixedCents: 0, refundReserveBps: 1000 });
    expect(m.paymentFeesCents).toBe(175);
    expect(m.refundReserveCents).toBe(500);
    expect(m.contributionCents).toBe(5000 - 1000 - 175 - 500);
  });

  it("has no break-even price when the rates take the whole sale", () => {
    expect(computeMargin({ priceCents: 5000, supplierCostCents: 100, refundReserveBps: 9800 }).breakEvenPriceCents).toBeNull();
  });
});
