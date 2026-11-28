// SR-02: the margin calculator. It is the unit-economics worksheet in .docs/BUSINESS_NOTES.md (Section 3) as
// code. Everything is integer cents; rates are basis points (1 bp = 0.01%), so no float touches money (CT-02).
// This is an analysis for the operator in the back office. It never sets a price the customer pays.

export interface MarginInput {
  /** What the customer pays for one order, before sales tax. */
  priceCents: number;
  supplierCostCents: number;
  agentFeeCents?: number;
  /** DDP shipping. */
  shippingCents?: number;
  /** Only when the line is not DDP. */
  dutyCents?: number;
  /** Packaging and the insert. */
  packagingCents?: number;
  /** Card fee rate in basis points. Default 290 (Stripe's standard US rate, 2.9%). */
  paymentFeeBps?: number;
  /** Fixed card fee per order. Default 30. */
  paymentFeeFixedCents?: number;
  /** Refunds, reships and "keep it" replacements, in basis points of the price. Default 400 (4%). */
  refundReserveBps?: number;
  /** What one purchase costs in ads. Optional; when set the result includes profit per order. */
  cacCents?: number;
}

export const DEFAULT_PAYMENT_FEE_BPS = 290;
export const DEFAULT_PAYMENT_FEE_FIXED_CENTS = 30;
export const DEFAULT_REFUND_RESERVE_BPS = 400;

/** Below this share of the price the margin is thin. */
export const THIN_MARGIN_BPS = 3000;
/** Cold social traffic often costs $15 or more per purchase (BUSINESS_NOTES); less than this per order is thin. */
export const THIN_CONTRIBUTION_CENTS = 1500;
/** A break-even ROAS above this is hard to reach with cold traffic. */
export const HIGH_ROAS = 3;

export type MarginWarningCode = "no_price" | "loses_money" | "thin_margin" | "low_contribution" | "high_roas" | "loses_at_cac";
export interface MarginWarning {
  code: MarginWarningCode;
  level: "error" | "warning";
  message: string;
}

export interface MarginResult {
  priceCents: number;
  landedCostCents: number;
  paymentFeesCents: number;
  refundReserveCents: number;
  /** Price minus landed cost, payment fees and the refund reserve. Can be negative. */
  contributionCents: number;
  /** Contribution as basis points of the price; null with no price. */
  contributionBps: number | null;
  /** Price divided by contribution, rounded to two decimals. Null when the contribution is zero or less. */
  breakEvenRoas: number | null;
  /** The lowest price whose contribution is not negative. Null when the rates leave nothing of each sale. */
  breakEvenPriceCents: number | null;
  /** Contribution minus the CAC; null unless a CAC was given. */
  profitPerOrderCents: number | null;
  warnings: MarginWarning[];
}

const cents = (n: number | undefined) => Math.max(0, Math.round(n ?? 0));
const share = (amount: number, bps: number) => Math.round((amount * bps) / 10_000);
const dollars = (c: number) => `$${(c / 100).toFixed(2)}`;

export function landedCostCents(input: Pick<MarginInput, "supplierCostCents" | "agentFeeCents" | "shippingCents" | "dutyCents" | "packagingCents">): number {
  return cents(input.supplierCostCents) + cents(input.agentFeeCents) + cents(input.shippingCents) + cents(input.dutyCents) + cents(input.packagingCents);
}

export function computeMargin(input: MarginInput): MarginResult {
  const price = cents(input.priceCents);
  const feeBps = input.paymentFeeBps ?? DEFAULT_PAYMENT_FEE_BPS;
  const feeFixed = cents(input.paymentFeeFixedCents ?? DEFAULT_PAYMENT_FEE_FIXED_CENTS);
  const reserveBps = input.refundReserveBps ?? DEFAULT_REFUND_RESERVE_BPS;
  const landed = landedCostCents(input);

  const contributionAt = (p: number) => p - landed - (share(p, feeBps) + feeFixed) - share(p, reserveBps);
  const paymentFees = price === 0 ? 0 : share(price, feeBps) + feeFixed;
  const reserve = share(price, reserveBps);
  const contribution = price === 0 ? 0 - landed : contributionAt(price);

  // Break-even price: landed + fixed fee = p * (1 - fee - reserve). Rounding can leave it one cent short, so step up.
  const keep = 10_000 - feeBps - reserveBps;
  let breakEvenPrice: number | null = null;
  if (keep > 0) {
    breakEvenPrice = Math.ceil(((landed + feeFixed) * 10_000) / keep);
    while (contributionAt(breakEvenPrice) < 0) breakEvenPrice += 1;
    while (breakEvenPrice > 0 && contributionAt(breakEvenPrice - 1) >= 0) breakEvenPrice -= 1;
  }

  const breakEvenRoas = price > 0 && contribution > 0 ? Math.round((price / contribution) * 100) / 100 : null;
  const contributionBps = price > 0 ? Math.round((contribution * 10_000) / price) : null;
  const cac = input.cacCents === undefined ? null : cents(input.cacCents);
  const profit = cac === null ? null : contribution - cac;

  const warnings: MarginWarning[] = [];
  if (price === 0) {
    warnings.push({ code: "no_price", level: "error", message: "Set a selling price to see the margin." });
  } else if (contribution <= 0) {
    warnings.push({ code: "loses_money", level: "error", message: `Every order loses ${dollars(-contribution)} before any ads. The price must be at least ${breakEvenPrice === null ? "higher" : dollars(breakEvenPrice)} just to break even.` });
  } else {
    if (contributionBps !== null && contributionBps < THIN_MARGIN_BPS) {
      warnings.push({ code: "thin_margin", level: "warning", message: `Only ${(contributionBps / 100).toFixed(1)}% of the price is left after costs. Below ${THIN_MARGIN_BPS / 100}% is thin.` });
    }
    if (contribution < THIN_CONTRIBUTION_CENTS) {
      warnings.push({ code: "low_contribution", level: "warning", message: `${dollars(contribution)} per order is less than the ${dollars(THIN_CONTRIBUTION_CENTS)} that one cold ad purchase often costs.` });
    }
    if (breakEvenRoas !== null && breakEvenRoas > HIGH_ROAS) {
      warnings.push({ code: "high_roas", level: "warning", message: `Ads must return ${breakEvenRoas.toFixed(2)} times their cost to break even. Above ${HIGH_ROAS} is hard to reach.` });
    }
  }
  if (profit !== null && price > 0 && contribution > 0 && profit < 0) {
    warnings.push({ code: "loses_at_cac", level: "warning", message: `At ${dollars(cac ?? 0)} per purchase in ads, each order loses ${dollars(-profit)}.` });
  }

  return {
    priceCents: price,
    landedCostCents: landed,
    paymentFeesCents: paymentFees,
    refundReserveCents: reserve,
    contributionCents: contribution,
    contributionBps,
    breakEvenRoas,
    breakEvenPriceCents: breakEvenPrice,
    profitPerOrderCents: profit,
    warnings,
  };
}
