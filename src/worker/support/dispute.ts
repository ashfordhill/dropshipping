import { z } from "zod";
import { formatMoney } from "../../shared/money.ts";
import { recordEvent, listEvents } from "../orders/events";
import { loadOrderItems, openOperatorTask, type OrderRow } from "../orders/lifecycle";

// Slice 10: `charge.dispute.created`. A chargeback is the main threat to the Stripe account (BUSINESS_NOTES),
// and Stripe gives a short deadline to answer, so the operator gets a task at once with the evidence
// Stripe asks for already gathered: what was bought, where it was sent, its tracking, when it was
// delivered, what the customer was told by email, and any refund or report on record. Nothing is submitted
// to Stripe for the operator.

const disputeSchema = z.object({
  id: z.string().min(1),
  amount: z.number().nullish(),
  currency: z.string().nullish(),
  reason: z.string().nullish(),
  status: z.string().nullish(),
  payment_intent: z.union([z.string(), z.object({ id: z.string() })]).nullish(),
  evidence_details: z.object({ due_by: z.number().nullish() }).nullish(),
});

export interface DisputeEvent {
  id: string;
  type: string;
  data: { object: unknown };
}

const iso = (unixSeconds: number) => new Date(unixSeconds * 1000).toISOString();
const day = (value: string) => value.slice(0, 10);

export interface EvidenceBundle {
  order: { number: string; placedAt: string; customerName: string; email: string; totalCents: number; currency: string; shipTo: string };
  items: string[];
  parcels: { carrier: string; trackingNumber: string; shippedAt: string | null }[];
  deliveredAt: string | null;
  emailsSent: { at: string; subject: string }[];
  refunds: { at: string; amountCents: number; reason: string }[];
  customerReports: { at: string; category: string }[];
}

/** Everything the record holds that answers a dispute: tracking, delivery date and the emails sent. */
export async function buildEvidence(db: D1Database, order: OrderRow): Promise<EvidenceBundle> {
  const events = await listEvents(db, order.id);
  const items = await loadOrderItems(db, order.id);
  const parcels = await db
    .prepare("SELECT DISTINCT carrier, tracking_number AS trackingNumber, shipped_at AS shippedAt FROM fulfillments WHERE order_id = ?1 AND tracking_number IS NOT NULL ORDER BY shipped_at, tracking_number")
    .bind(order.id)
    .all<{ carrier: string; trackingNumber: string; shippedAt: string | null }>();
  const address = JSON.parse(order.shippingAddress) as Record<string, string | undefined>;
  const delivered = events.find((e) => e.type === "status_changed" && e.toStatus === "delivered");
  return {
    order: {
      number: order.number,
      placedAt: order.createdAt,
      customerName: order.customerName,
      email: order.email,
      totalCents: order.totalCents,
      currency: order.currency,
      shipTo: [address.name, address.line1, address.line2, address.city, address.state, address.postalCode, address.country].filter(Boolean).join(", "),
    },
    items: items.map((i) => `${i.quantity} x ${i.title}${i.variantTitle ? ` (${i.variantTitle})` : ""}`),
    parcels: parcels.results,
    deliveredAt: delivered?.occurredAt ?? null,
    emailsSent: events.filter((e) => e.type === "email_sent").map((e) => ({ at: e.occurredAt, subject: String(e.detail.subject ?? "") })),
    refunds: events.filter((e) => e.type === "refund_issued").map((e) => ({ at: e.occurredAt, amountCents: Number(e.detail.amountCents ?? 0), reason: String(e.detail.reason ?? "").replace(/-/g, " ") })),
    customerReports: events.filter((e) => e.type === "issue_reported").map((e) => ({ at: e.occurredAt, category: String(e.detail.category ?? "") })),
  };
}

/** The bundle as plain text, ready to paste into Stripe's evidence form. */
export function evidenceText(bundle: EvidenceBundle): string {
  const o = bundle.order;
  const lines = [
    `Order ${o.number}, placed ${day(o.placedAt)}, total ${formatMoney(o.totalCents, o.currency)}.`,
    `Customer: ${o.customerName} <${o.email}>`,
    `Shipping address: ${o.shipTo}`,
    `Items: ${bundle.items.join("; ") || "none recorded"}`,
    bundle.parcels.length > 0 ? `Tracking: ${bundle.parcels.map((p) => `${p.carrier} ${p.trackingNumber}${p.shippedAt ? ` (shipped ${day(p.shippedAt)})` : ""}`).join("; ")}` : "Tracking: none recorded",
    bundle.deliveredAt ? `Delivered: ${day(bundle.deliveredAt)}` : "Delivered: no delivery recorded",
    bundle.emailsSent.length > 0 ? `Emails sent to the customer:\n${bundle.emailsSent.map((e) => `  - ${day(e.at)}: ${e.subject}`).join("\n")}` : "Emails sent to the customer: none recorded",
  ];
  if (bundle.refunds.length > 0) lines.push(`Refunds already issued: ${bundle.refunds.map((r) => `${formatMoney(r.amountCents, o.currency)} on ${day(r.at)} (${r.reason})`).join("; ")}`);
  if (bundle.customerReports.length > 0) lines.push(`Problem reports from the customer: ${bundle.customerReports.map((r) => `${r.category.replace(/_/g, " ")} on ${day(r.at)}`).join("; ")}`);
  return lines.join("\n");
}

export type DisputeOutcome = { status: 200 | 400; result: string };

/** Opens the operator task for a new dispute. Handled once per dispute id, however often Stripe repeats the event. */
export async function handleDisputeCreated(env: Env, event: DisputeEvent, findOrder: (paymentIntentId: string) => Promise<OrderRow | null>): Promise<DisputeOutcome> {
  const parsed = disputeSchema.safeParse(event.data.object);
  if (!parsed.success) {
    console.error("stripe dispute event has an unexpected shape", { event: event.id });
    return { status: 400, result: "bad_dispute" };
  }
  const dispute = parsed.data;
  const intent = typeof dispute.payment_intent === "string" ? dispute.payment_intent : dispute.payment_intent?.id;
  const order = intent ? await findOrder(intent) : null;
  if (!order) {
    // One Stripe account can carry payments this store did not take; they are not ours to answer.
    console.error("stripe dispute is for a payment with no order here; ignored", { event: event.id, dispute: dispute.id });
    return { status: 200, result: "unknown_payment" };
  }
  const bundle = await buildEvidence(env.DB, order);
  const dueBy = dispute.evidence_details?.due_by ? iso(dispute.evidence_details.due_by) : null;
  const reason = (dispute.reason ?? "unknown").replace(/_/g, " ");
  const amountCents = dispute.amount ?? order.totalCents;
  const currency = (dispute.currency ?? order.currency).toUpperCase();
  await recordEvent(env.DB, { orderId: order.id, key: `dispute:${dispute.id}`, type: "dispute_opened", actor: { kind: "system", id: "stripe" }, detail: { disputeId: dispute.id, reason, amountCents, currency, ...(dueBy ? { dueBy } : {}) } });
  await openOperatorTask(env, order, `dispute-${dispute.id}`, {
    kind: "dispute",
    title: `Dispute on ${order.number}: ${reason}${dueBy ? ` (answer by ${day(dueBy)})` : ""}`,
    detail: { disputeId: dispute.id, reason, amountCents, currency, dueBy, evidence: bundle, evidenceText: evidenceText(bundle) },
  });
  return { status: 200, result: "dispute_task" };
}
