import { formatMoney } from "../../shared/money.ts";

export const money = (cents: number, currency = "USD") => formatMoney(cents, currency);

export function when(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(iso)) + " UTC";
}

export const STATUS_CHOICES = [
  { id: "paid", name: "Order received" },
  { id: "placing", name: "Placing" },
  { id: "awaitingVendor", name: "Waiting for the vendor" },
  { id: "needsAttention", name: "Needs attention" },
  { id: "vendorConfirmed", name: "Vendor confirmed" },
  { id: "late", name: "Delayed" },
  { id: "shipped", name: "Shipped" },
  { id: "delivered", name: "Delivered" },
  { id: "refunded", name: "Refunded" },
];

export const statusName = (id: string) => STATUS_CHOICES.find((c) => c.id === id)?.name ?? id;

export const TASK_KIND_NAMES: Record<string, string> = {
  place_vendor_order: "Place the order with the vendor",
  enter_tracking: "Enter tracking",
  vendor_silent: "Vendor has not confirmed",
  delivery_unconfirmed: "No delivery confirmation",
  refund_failed: "Refund failed",
  cancel_vendor_order: "Cancel the vendor order",
  no_vendor_offer: "No vendor offer",
  adapter_unavailable: "No adapter available",
  vendor_needs_operator: "The vendor needs a person",
  approve_vendor_payment: "Approve paying the vendor",
  vendor_order_cancelled: "The vendor cancelled the order",
  vendor_payment_failed: "The vendor would not take payment",
  vendor_balance_low: "Vendor account balance is low",
  adapter_misconfigured: "Vendor offer settings are incomplete",
  customer_issue: "Customer reported a problem",
  dispute: "Stripe dispute",
};
export const taskKindName = (kind: string) => TASK_KIND_NAMES[kind] ?? (kind.startsWith("placement_") ? "The vendor rejected the order" : kind.replace(/_/g, " "));
