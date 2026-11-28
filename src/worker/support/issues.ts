import { and, eq } from "drizzle-orm";
import { createDb } from "../../db/client";
import { orders } from "../../db/schema";
import type { IssueResolutionInput } from "../../shared/support/schemas.ts";
import { issuePhotoKey, ISSUE_CATEGORY_LABELS, MAX_ISSUES_PER_ORDER, MAX_OPEN_ISSUES_PER_ORDER, MAX_PHOTO_BYTES, type IssueCategory } from "../../shared/support/schemas.ts";
import { sniffImage } from "../admin/images";
import { paymentsMode } from "../payments/mode";
import { stripeClient } from "../payments/stripe";
import { recordEvent } from "../orders/events";
import { orderOrigin, openOperatorTask, sendOrderEmail, type OrderRow } from "../orders/lifecycle";

// Slice 10: a customer reports a problem with an order from the status page (optionally with a photo). The
// report opens one operator task. The operator ends it with a refund, a partial refund or a reshipment, or
// declines it; the customer is told each time. None of this changes the order's status: the order state
// machine (OF-01) has no refund edge after shipping, so a support refund is an `order_events` row only.

/** Statuses a customer may report a problem from. An order that has not shipped has the cancel link instead. */
export const REPORTABLE_STATUSES = ["shipped", "delivered"] as const;

export type ReportOutcome =
  | { ok: true; issueId: string; taskId: string }
  | { ok: false; status: 400 | 409 | 413 | 415; error: string; message: string };

export async function reportIssue(
  env: Env,
  order: OrderRow,
  input: { category: IssueCategory; description: string },
  photo: File | null,
): Promise<ReportOutcome> {
  if (!(REPORTABLE_STATUSES as readonly string[]).includes(order.status)) {
    return { ok: false, status: 409, error: "not_allowed", message: "You can report a problem once your order has shipped. Before that, check the order status page or cancel from the link in your email." };
  }
  const existing = await env.DB.prepare("SELECT status FROM issue_reports WHERE order_id = ?1").bind(order.id).all<{ status: string }>();
  if (existing.results.filter((r) => r.status === "open").length >= MAX_OPEN_ISSUES_PER_ORDER) {
    return { ok: false, status: 409, error: "already_open", message: "We already have a report open for this order. We will email you as soon as we have an answer." };
  }
  if (existing.results.length >= MAX_ISSUES_PER_ORDER) {
    return { ok: false, status: 409, error: "too_many", message: "This order has reached its limit of reports. Please use the contact form and quote your order number." };
  }

  const issueId = crypto.randomUUID();
  let photoFile: string | null = null;
  if (photo && photo.size > 0) {
    if (photo.size > MAX_PHOTO_BYTES) return { ok: false, status: 413, error: "photo_too_big", message: `The photo can be at most ${MAX_PHOTO_BYTES / 1024 / 1024} MB.` };
    const bytes = new Uint8Array(await photo.arrayBuffer());
    // The type is read from the bytes, never from the file's name or declared type. SVG is refused: it can carry script.
    const kind = sniffImage(bytes);
    if (!kind || kind === "svg") return { ok: false, status: 415, error: "photo_type", message: "Please use a JPG, PNG or WebP photo." };
    photoFile = `photo.${kind}`;
    await env.MEDIA.put(issuePhotoKey(issueId, photoFile), bytes, { httpMetadata: { contentType: kind === "jpg" ? "image/jpeg" : `image/${kind}` } });
  }

  const now = new Date().toISOString();
  const taskKey = `issue-${issueId}`;
  await env.DB
    .prepare("INSERT INTO issue_reports (id, order_id, category, description, photo_file, status, task_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'open', ?6, ?7)")
    .bind(issueId, order.id, input.category, input.description, photoFile, `task_${order.id}_${taskKey}`, now)
    .run();
  await recordEvent(env.DB, { orderId: order.id, key: `issue-reported:${issueId}`, type: "issue_reported", actor: { kind: "customer" }, detail: { issueId, category: input.category, hasPhoto: Boolean(photoFile) } });
  await openOperatorTask(env, order, taskKey, {
    kind: "customer_issue",
    title: `Customer reported a problem: ${ISSUE_CATEGORY_LABELS[input.category]}`,
    detail: { issueId, category: input.category, description: input.description, photoFile, ...(photoFile ? { photoUrl: `/api/admin/media/issues/${issueId}/${photoFile}` } : {}), orderTotalCents: order.totalCents, currency: order.currency },
  });
  try {
    const origin = await orderOrigin(env.DB, order);
    await sendOrderEmail(env, order, `issue-received:${issueId}`, { kind: "issue-received", lookupUrl: `${origin}/orders/lookup?number=${encodeURIComponent(order.number)}` });
  } catch (error) {
    // The report is saved and the operator told; a failed acknowledgement is not worth losing it for.
    console.error("issue acknowledgement email failed", { order: order.number, error: String(error) });
  }
  return { ok: true, issueId, taskId: `task_${order.id}_${taskKey}` };
}

async function refundedSoFar(db: D1Database, orderId: string): Promise<number> {
  const row = await db.prepare("SELECT COALESCE(SUM(json_extract(detail, '$.amountCents')), 0) AS n FROM order_events WHERE order_id = ?1 AND type = 'refund_issued'").bind(orderId).first<{ n: number }>();
  return row?.n ?? 0;
}

export type ResolveOutcome = { ok: true; summary: Record<string, unknown> } | { ok: false; status: 404 | 409 | 502; error: string; message: string };

/** The operator's answer to a customer's report. Safe to repeat: a refund is keyed to the report at Stripe and in the event log. */
export async function resolveIssue(env: Env, order: OrderRow, issueId: string, input: IssueResolutionInput, who: string): Promise<ResolveOutcome> {
  const issue = await env.DB.prepare("SELECT id, status FROM issue_reports WHERE id = ?1 AND order_id = ?2").bind(issueId, order.id).first<{ id: string; status: string }>();
  if (!issue) return { ok: false, status: 404, error: "issue_missing", message: "The customer's report for this task cannot be found." };
  const actor = { kind: "operator", id: who } as const;
  let outcome: string = input.action;
  let summary: Record<string, unknown> = { action: input.action };

  if (input.action === "refund" || input.action === "partial_refund") {
    const refundKey = `refund-issue-${issueId}`;
    const prior = (await env.DB.prepare("SELECT detail FROM order_events WHERE order_id = ?1 AND key = ?2").bind(order.id, refundKey).first<{ detail: string }>());
    if (prior) {
      // An earlier attempt refunded and then failed to close the task; do not refund twice or recompute.
      const detail = JSON.parse(prior.detail) as { amountCents: number; partial: boolean };
      outcome = detail.partial ? "partial_refund" : "refund";
      summary = { action: outcome, amountCents: detail.amountCents };
    } else {
      const remaining = order.totalCents - (await refundedSoFar(env.DB, order.id));
      if (remaining <= 0) return { ok: false, status: 409, error: "nothing_to_refund", message: "The whole payment has already been refunded." };
      const amountCents = input.action === "refund" ? remaining : input.amountCents;
      if (amountCents > remaining) return { ok: false, status: 409, error: "too_much", message: `Only ${(remaining / 100).toFixed(2)} ${order.currency} is left to refund on this order.` };
      let reference: string;
      if (paymentsMode(env).mode === "fake") {
        reference = `fake_re_issue_${issueId}`;
      } else {
        if (!order.paymentIntentId) return { ok: false, status: 409, error: "no_payment", message: "The order has no payment to refund." };
        try {
          const refund = await stripeClient(env).refunds.create(
            { payment_intent: order.paymentIntentId, amount: amountCents, reason: "requested_by_customer", metadata: { order: order.number, issue: issueId } },
            { idempotencyKey: refundKey },
          );
          reference = refund.id;
        } catch (error) {
          console.error("support refund failed", { order: order.number, error: String(error) });
          return { ok: false, status: 502, error: "refund_failed", message: "Stripe did not accept the refund. Nothing was refunded; try again." };
        }
      }
      const partial = amountCents < order.totalCents;
      await recordEvent(env.DB, { orderId: order.id, key: refundKey, type: "refund_issued", actor, detail: { amountCents, currency: order.currency, reference, reason: "issue", partial, issueId } });
      outcome = partial ? "partial_refund" : "refund";
      summary = { action: outcome, amountCents };
    }
    await emailOnce(env, order, `refund-issue:${issueId}`, { kind: "refund", amountCents: Number(summary.amountCents), reason: "issue" });
  } else if (input.action === "reship") {
    await recordEvent(env.DB, {
      orderId: order.id,
      key: `reship-${issueId}`,
      type: "reshipment_ordered",
      actor,
      detail: { issueId, ...(input.carrier ? { carrier: input.carrier } : {}), ...(input.trackingNumber ? { trackingNumber: input.trackingNumber } : {}), ...(input.note ? { note: input.note } : {}) },
    });
    const origin = await orderOrigin(env.DB, order);
    await emailOnce(env, order, `reship:${issueId}`, {
      kind: "reshipment",
      ...(input.carrier && input.trackingNumber ? { parcel: { carrier: input.carrier, trackingNumber: input.trackingNumber } } : {}),
      lookupUrl: `${origin}/orders/lookup?number=${encodeURIComponent(order.number)}`,
    });
    summary = { action: "reship", ...(input.trackingNumber ? { trackingNumber: input.trackingNumber } : {}) };
  } else {
    await recordEvent(env.DB, { orderId: order.id, key: `issue-declined:${issueId}`, type: "issue_declined", actor, detail: { issueId, ...(input.note ? { note: input.note } : {}) } });
    await emailOnce(env, order, `issue-declined:${issueId}`, { kind: "issue-declined" });
    summary = { action: "decline" };
  }

  await env.DB.prepare("UPDATE issue_reports SET status = 'resolved', outcome = ?2, resolved_at = ?3 WHERE id = ?1 AND status = 'open'").bind(issueId, outcome, new Date().toISOString()).run();
  return { ok: true, summary };
}

async function emailOnce(env: Env, order: OrderRow, key: string, content: Parameters<typeof sendOrderEmail>[3]): Promise<void> {
  // The refund or reshipment is already recorded; a failed email is logged and must not undo or block it.
  try {
    await sendOrderEmail(env, order, key, content);
  } catch (error) {
    console.error("support email failed", { order: order.number, error: String(error) });
  }
}

export async function findOrderByNumber(env: Env, brandSlug: string, number: string): Promise<OrderRow | null> {
  return (await createDb(env.DB).select().from(orders).where(and(eq(orders.number, number.toUpperCase()), eq(orders.brandSlug, brandSlug))).limit(1))[0] ?? null;
}
