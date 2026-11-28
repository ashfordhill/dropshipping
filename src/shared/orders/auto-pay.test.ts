import { describe, expect, it } from "vitest";
import { decidePayment, NO_AUTO_PAY, type PaymentPolicy } from "./auto-pay.ts";

const on: PaymentPolicy = { autoPay: true, limitCents: 5000, limitCurrency: "USD", approved: false };

describe("auto-pay policy (OF-05)", () => {
  it("waits for the operator by default", () => {
    expect(decidePayment(NO_AUTO_PAY, 1, "USD")).toEqual({ pay: false, reason: "auto_pay_off" });
    expect(decidePayment({ ...NO_AUTO_PAY, limitCents: 99999 }, 1, "USD")).toEqual({ pay: false, reason: "auto_pay_off" });
  });

  it("pays a payment at or below the limit, and holds one above it", () => {
    expect(decidePayment(on, 4999, "USD")).toEqual({ pay: true, basis: "auto_pay" });
    expect(decidePayment(on, 5000, "USD")).toEqual({ pay: true, basis: "auto_pay" });
    expect(decidePayment(on, 5001, "USD")).toEqual({ pay: false, reason: "over_limit" });
    expect(decidePayment({ ...on, limitCents: 0 }, 1, "USD")).toEqual({ pay: false, reason: "over_limit" });
  });

  it("holds a payment in another currency, and an amount that is not whole cents", () => {
    expect(decidePayment(on, 100, "CNY")).toEqual({ pay: false, reason: "currency_differs" });
    expect(decidePayment(on, 10.5, "USD")).toEqual({ pay: false, reason: "over_limit" });
    expect(decidePayment(on, -1, "USD")).toEqual({ pay: false, reason: "over_limit" });
  });

  it("pays what the operator approved, whatever the limit", () => {
    expect(decidePayment({ ...NO_AUTO_PAY, approved: true }, 900000, "USD")).toEqual({ pay: true, basis: "operator_approved" });
  });
});
