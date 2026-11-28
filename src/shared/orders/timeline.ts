import { formatMoney } from "../money.ts";
import type { Actor } from "./state-machine.ts";

// One place that turns an `order_events` row into words. The simulator prints every event; the order
// status page shows only the ones a customer should see, in the customer's words (OF-07, OF-08).

export interface TimelineEvent {
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  actorKind: Actor["kind"];
  actorId?: string | null;
  detail: Record<string, unknown>;
  occurredAt: string;
}

const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);

function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
}

/** What happened, for the operator and the simulator. */
export function describeEvent(e: TimelineEvent): string {
  const d = e.detail;
  switch (e.type) {
    case "ship_by_set":
      return `Deadlines set: ship by ${shortDate(str(d.shipBy))} (promised ${shortDate(str(d.promisedShipBy))})`;
    case "status_changed":
      return `Status ${e.fromStatus ?? "?"} -> ${e.toStatus ?? "?"}${d.note ? `: ${str(d.note)}` : ""}`;
    case "vendor_placed":
      return `Placed ${str(d.sku)} with ${str(d.vendor)}${d.fallback ? " (fallback offer)" : ""}, vendor ref ${str(d.vendorOrderRef)}, cost ${formatMoney(Number(d.costCents ?? 0), str(d.currency, "USD"))}${d.paidBy ? `, paid ${d.paidBy === "auto_pay" ? "automatically (auto-pay)" : "after the operator approved it"}` : ""}`;
    case "vendor_confirmation_received":
      return "The vendor's system reports the order confirmed";
    case "vendor_payment_declined":
      return `Operator declined paying ${str(d.vendor)} for ${str(d.title)}`;
    case "vendor_rejected":
      return `${str(d.vendor)} rejected ${str(d.sku)}: ${str(d.reason).replace(/_/g, " ")}${d.detail ? ` (${str(d.detail)})` : ""}`;
    case "vendor_order_recorded":
      return `Operator placed ${str(d.sku)} with the vendor: ref ${str(d.vendorOrderRef)}, cost ${formatMoney(Number(d.costCents ?? 0), str(d.currency, "USD"))}, paid by ${str(d.paymentMethod).replace(/_/g, " ")}`;
    case "operator_task_done":
      return `Operator completed a task: ${str(d.title)}${d.action ? ` (${str(d.action)})` : ""}`;
    case "operator_task_opened":
      return `Operator task opened: ${str(d.title)}`;
    case "operator_resolved":
      return `Operator answered: ${str(d.action)}`;
    case "operator_timeout":
      return `No operator answer before the ship-by date`;
    case "parcel_shipped":
      return `Parcel shipped with ${str(d.carrier)}, tracking ${str(d.trackingNumber)}${d.note ? ` (${str(d.note)})` : ""}`;
    case "delay_notice_sent":
      return `Delay notice ${Number(d.round)}: new ship date ${shortDate(str(d.revisedShipBy))}${d.silenceIsConsent ? ", silence counts as consent" : ", customer must confirm"}`;
    case "customer_consented":
      return `Customer confirmed they will wait until ${shortDate(str(d.revisedShipBy))}`;
    case "refund_issued":
      return `Refund issued: ${formatMoney(Number(d.amountCents ?? 0), str(d.currency, "USD"))}${d.partial ? " (partial)" : ""} (${str(d.reason).replace(/-/g, " ")})`;
    case "issue_reported":
      return `Customer reported a problem: ${str(d.category).replace(/_/g, " ")}${d.hasPhoto ? " (with a photo)" : ""}`;
    case "reshipment_ordered":
      return `Operator is reshipping the order${d.trackingNumber ? `, tracking ${str(d.trackingNumber)}` : ""}${d.note ? ` (${str(d.note)})` : ""}`;
    case "issue_declined":
      return `Operator declined the customer's report${d.note ? `: ${str(d.note)}` : ""}`;
    case "dispute_opened":
      return `Stripe dispute opened: ${str(d.reason)}, ${formatMoney(Number(d.amountCents ?? 0), str(d.currency, "USD"))}${d.dueBy ? `, answer by ${shortDate(str(d.dueBy))}` : ""}`;
    case "email_sent":
      return `Email to customer: "${str(d.subject)}"`;
    default:
      return e.type.replace(/_/g, " ");
  }
}

export interface CustomerTimelineEntry {
  at: string;
  text: string;
}

/** What the customer may see on the status page. Internal states, vendors and costs are never shown. */
export function customerTimeline(events: TimelineEvent[], placedAt: string): CustomerTimelineEntry[] {
  const out: CustomerTimelineEntry[] = [{ at: placedAt, text: "Order placed" }];
  for (const e of events) {
    const d = e.detail;
    if (e.type === "status_changed" && e.toStatus === "vendorConfirmed") out.push({ at: e.occurredAt, text: "Confirmed with our supplier and being prepared" });
    else if (e.type === "status_changed" && e.toStatus === "late") out.push({ at: e.occurredAt, text: "Delayed: it did not ship by the date we planned" });
    else if (e.type === "delay_notice_sent") out.push({ at: e.occurredAt, text: `New expected ship date: ${shortDate(str(d.revisedShipBy))}` });
    else if (e.type === "customer_consented") out.push({ at: e.occurredAt, text: "You confirmed you will wait" });
    else if (e.type === "parcel_shipped") out.push({ at: e.occurredAt, text: `Shipped with ${str(d.carrier)}, tracking ${str(d.trackingNumber)}` });
    else if (e.type === "status_changed" && e.toStatus === "delivered") out.push({ at: e.occurredAt, text: "Delivered" });
    else if (e.type === "issue_reported") out.push({ at: e.occurredAt, text: "You reported a problem. We are looking into it" });
    else if (e.type === "reshipment_ordered") out.push({ at: e.occurredAt, text: "A replacement is being sent" });
    else if (e.type === "issue_declined") out.push({ at: e.occurredAt, text: "We reviewed your report and cannot offer a refund or replacement" });
    else if (e.type === "refund_issued") out.push({ at: e.occurredAt, text: `Refunded ${formatMoney(Number(d.amountCents ?? 0), str(d.currency, "USD"))}` });
  }
  return out;
}
