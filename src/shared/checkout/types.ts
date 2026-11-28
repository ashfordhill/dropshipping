import { z } from "zod";
import type { CustomerTimelineEntry } from "../orders/timeline.ts";
// Shapes shared by the cart, checkout and order lookup. Prices are integer cents plus a currency
// code and are computed on the server only (CT-02).

export const MAX_LINE_QUANTITY = 10;
export const MAX_CART_LINES = 20;

export const cartLineSchema = z.object({
  variantId: z.string().min(1).max(64),
  quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
});
export const cartRequestSchema = z.object({
  items: z.array(cartLineSchema).min(1).max(MAX_CART_LINES),
});
export type CartLine = z.infer<typeof cartLineSchema>;

export interface PricedLine {
  variantId: string;
  productSlug: string;
  title: string;
  variantTitle: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  image: { url: string; alt: string } | null;
}

export interface CartQuote {
  currency: string;
  lines: PricedLine[];
  /** Variant ids that cannot be bought any more (hidden, retired, unknown). */
  unavailable: string[];
  subtotalCents: number;
  shipping: { label: string; amountCents: number };
  totalCents: number;
  /** Worst-case days from order to delivery over the cart, for the shipping option estimate. */
  deliveryDays: { min: number; max: number };
}

export interface OrderLookupResult {
  number: string;
  status: string;
  placedAt: string;
  currency: string;
  items: { title: string; variantTitle: string; quantity: number; unitPriceCents: number }[];
  subtotalCents: number;
  shippingCents: number;
  discountCents: number;
  totalCents: number;
  /** Filled by the fulfillment workflow. */
  tracking: { carrier: string; number: string; note?: string }[];
  /** What the customer may see of the order's history (OF-07). */
  timeline: CustomerTimelineEntry[];
  /** The latest ship date promised in a delay notice, while the order is delayed. */
  expectedShipBy?: string;
}

export interface FakeCheckoutView {
  id: string;
  status: "open" | "complete" | "expired";
  brandName: string;
  currency: string;
  lines: { title: string; variantTitle: string; quantity: number; lineTotalCents: number }[];
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
}

export const fakeCompleteSchema = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().min(1).max(100),
  line1: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1).max(60),
  state: z.string().trim().min(2).max(30),
  postalCode: z.string().trim().min(3).max(12),
});
export type FakeCompleteRequest = z.infer<typeof fakeCompleteSchema>;

export const lookupRequestSchema = z.object({
  orderNumber: z.string().trim().min(3).max(30),
  email: z.string().trim().min(3).max(254),
});
