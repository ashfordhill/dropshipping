// OF-05: vendor payment needs the operator's approval by default. Auto-pay is opt-in per vendor, and its
// spending limit caps each payment: a payment at or below the limit is made automatically, and a payment
// above it always waits for the operator. Money is integer cents (CT-02).

export interface PaymentPolicy {
  /** The vendor has auto-pay switched on. */
  autoPay: boolean;
  /** The most one automatic payment may be, in cents of `limitCurrency`. */
  limitCents: number;
  limitCurrency: string;
  /** The operator has already approved this payment. */
  approved: boolean;
}

export type PaymentDecision = { pay: true; basis: "operator_approved" | "auto_pay" } | { pay: false; reason: "auto_pay_off" | "over_limit" | "currency_differs" };

export const NO_AUTO_PAY: PaymentPolicy = { autoPay: false, limitCents: 0, limitCurrency: "USD", approved: false };

/** Decides whether a payment of `amountCents` (in `currency`) may be made now. */
export function decidePayment(policy: PaymentPolicy, amountCents: number, currency: string): PaymentDecision {
  if (policy.approved) return { pay: true, basis: "operator_approved" };
  if (!policy.autoPay) return { pay: false, reason: "auto_pay_off" };
  // A limit set in one currency says nothing about a payment in another, so that payment is the operator's call.
  if (policy.limitCurrency !== currency) return { pay: false, reason: "currency_differs" };
  if (!Number.isInteger(amountCents) || amountCents < 0 || amountCents > policy.limitCents) return { pay: false, reason: "over_limit" };
  return { pay: true, basis: "auto_pay" };
}

export const PAYMENT_WAIT_REASONS: Record<Exclude<PaymentDecision, { pay: true }>["reason"], string> = {
  auto_pay_off: "Auto-pay is off for this vendor.",
  over_limit: "The payment is above this vendor's auto-pay limit.",
  currency_differs: "The payment is in a different currency from this vendor's auto-pay limit.",
};
