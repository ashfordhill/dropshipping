// OF-03: vendors are reached only through a VendorAdapter, chosen per vendor offer. A new adapter is
// registered in the registry and needs no change to the workflow.

import type { PaymentPolicy } from "../../../shared/orders/auto-pay.ts";

export interface PlaceOrderRequest {
  /** Stable across retries of the same line: use it as the vendor-side idempotency key. */
  idempotencyKey: string;
  orderNumber: string;
  /** 1 for the first time the order is placed, 2 after an operator asks for a retry, and so on. */
  attempt: number;
  item: { sku: string; vendorSku: string; title: string; variantTitle: string; quantity: number };
  shipTo: { name: string; line1: string; line2?: string; city: string; state: string; postalCode: string; country: string };
  offer: { id: string; vendorId: string; vendorName?: string; costCents: number; currency: string; config: Record<string, unknown> };
  /**
   * OF-05: how this vendor's payment is decided. Missing means the default: the operator approves it.
   * Re-sent with `approved: true` once the operator has approved the payment.
   */
  payment?: PaymentPolicy;
}

/**
 * An API adapter that may not pay yet answers `needs_operator` with a task of this kind (OF-05). The task's
 * detail carries `vendorOrderRef` (the reference the order has, or will have, at the vendor), `amountCents`
 * and `currency`. The router records the line as waiting for approval (its payment method is
 * `awaiting_approval`); once the operator approves, the same request is sent again with `payment.approved` set,
 * and the adapter places and pays it.
 */
export const APPROVE_PAYMENT_TASK_KIND = "approve_vendor_payment";
/** What a line's `payment_method` says while the operator has not yet approved paying its vendor. */
export const AWAITING_APPROVAL = "awaiting_approval";

/** A vendor API that needs credentials the Worker has not been given. */
export class VendorNotConfiguredError extends Error {
  constructor(readonly adapter: string, detail: string) {
    super(`The ${adapter} adapter is not set up: ${detail}`);
  }
}

/**
 * An adapter whose vendor is reached by hand answers `needs_operator` with a task of this kind. The router
 * treats it as placed (the operator records the vendor reference and cost later) rather than as a failure.
 */
export const PLACE_BY_HAND_TASK_KIND = "place_vendor_order";

export interface OperatorTaskDraft {
  kind: string;
  title: string;
  detail: Record<string, unknown>;
}

export type PlaceOrderResult =
  | { status: "placed"; vendorOrderRef: string; costCents: number; currency: string; paidBy?: "auto_pay" | "operator_approved" }
  | { status: "needs_operator"; task: OperatorTaskDraft }
  | { status: "rejected"; reason: "out_of_stock" | "price_changed" | "address_invalid" | "other"; detail?: string };

export interface VendorStatusUpdate {
  status: "confirmed" | "shipped" | "delivered" | "cancelled" | "unknown";
  /** Which of our vendor order references this is about. Set by `parseWebhook`, which is not told which order it is for. */
  vendorOrderRefs?: string[];
  trackingNumber?: string;
  carrier?: string;
  note?: string;
}

export interface VendorAdapter {
  readonly kind: "mock" | "assisted" | "api" | "web";
  placeOrder(req: PlaceOrderRequest): Promise<PlaceOrderResult>;
  getStatus?(vendorOrderRef: string): Promise<VendorStatusUpdate>;
  cancel?(vendorOrderRef: string): Promise<void>;
  parseWebhook?(request: Request): Promise<VendorStatusUpdate | null>;
}
