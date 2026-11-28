import { eq } from "drizzle-orm";
import { createDb } from "../../db/client";
import { orders } from "../../db/schema";
import { canTransition, isOrderStatus, type Actor } from "../../shared/orders/state-machine.ts";
import { paymentsMode } from "../payments/mode";
import { stripeClient } from "../payments/stripe";
import { emailSenderFor } from "../notify/email";
import { renderEmail, type EmailContent } from "../notify/templates";
import { recordEvent } from "./events";
import { loadBrand } from "./create";
import { notifyOperator } from "../notify/operator";

// Shared by the workflow and the customer's cancel link: loading an order, sending its emails, raising
// operator tasks, and the refund (which only the order state machine's `refunded` edges allow).

export type OrderRow = typeof orders.$inferSelect;

export async function loadOrder(db: D1Database, id: string): Promise<OrderRow | null> {
  return (await createDb(db).select().from(orders).where(eq(orders.id, id)).limit(1))[0] ?? null;
}

export async function loadOrderByPaymentIntent(db: D1Database, paymentIntentId: string): Promise<OrderRow | null> {
  return (await createDb(db).select().from(orders).where(eq(orders.paymentIntentId, paymentIntentId)).limit(1))[0] ?? null;
}

export async function loadOrderItems(db: D1Database, orderId: string) {
  const rows = await db
    .prepare("SELECT id, title, variant_title, quantity, unit_price_cents, sku FROM order_items WHERE order_id = ?1 ORDER BY id")
    .bind(orderId)
    .all<{ id: string; title: string; variant_title: string; quantity: number; unit_price_cents: number; sku: string }>();
  return rows.results.map((r) => ({ id: r.id, title: r.title, variantTitle: r.variant_title, quantity: r.quantity, unitPriceCents: r.unit_price_cents, sku: r.sku }));
}

/** The site the shopper started from; links in emails point back to it. */
export async function orderOrigin(db: D1Database, order: OrderRow): Promise<string> {
  const row = await db.prepare("SELECT origin FROM checkout_sessions WHERE id = ?1").bind(order.checkoutId).first<{ origin: string }>();
  return row?.origin ?? "";
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function newActionToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function tokenMatches(order: OrderRow, token: string): Promise<boolean> {
  return Boolean(order.actionTokenHash) && (await sha256Hex(token)) === order.actionTokenHash;
}

/** Sends one customer email and records it as an order event. A repeated call with the same key sends nothing. */
export async function sendOrderEmail(env: Env, order: OrderRow, key: string, content: EmailContent, at?: string): Promise<void> {
  const brand = await loadBrand(env.DB, order.brandSlug);
  if (!brand) throw new Error(`brand ${order.brandSlug} cannot be loaded`);
  const items = await loadOrderItems(env.DB, order.id);
  const exists = await env.DB.prepare("SELECT 1 AS x FROM order_events WHERE order_id = ?1 AND key = ?2").bind(order.id, `email:${key}`).first();
  if (exists) return;
  const message = await renderEmail(brand, { ...order, items }, content);
  await emailSenderFor(env).send(message);
  await recordEvent(env.DB, {
    orderId: order.id,
    key: `email:${key}`,
    type: "email_sent",
    at,
    detail: { template: content.kind, subject: message.subject },
  });
}

export async function openOperatorTask(
  env: Env,
  order: OrderRow,
  key: string,
  task: { kind: string; title: string; detail?: Record<string, unknown> },
  at?: string,
  options: { notify?: boolean } = {},
): Promise<void> {
  const db = env.DB;
  const id = `task_${order.id}_${key}`;
  const inserted = await db
    .prepare("INSERT OR IGNORE INTO operator_tasks (id, order_id, kind, title, detail, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'open', ?6)")
    .bind(id, order.id, task.kind, task.title, JSON.stringify(task.detail ?? {}), at ?? new Date().toISOString())
    .run();
  await recordEvent(db, { orderId: order.id, key: `task:${key}`, type: "operator_task_opened", at, detail: { kind: task.kind, title: task.title } });
  // A step the workflow retries opens the task once, so the operator is told once. A failed notice never
  // fails the order: the task is in the inbox either way.
  if ((inserted.meta.changes ?? 0) > 0 && options.notify !== false) {
    try {
      await notifyOperator(env, order, { id, kind: task.kind, title: task.title });
    } catch (error) {
      console.error("operator notification failed", { task: id, error: String(error) });
    }
  }
}

export type RefundReason = "customer-cancelled" | "could-not-fulfil" | "no-consent";

export class RefundNotAllowedError extends Error {}

/**
 * Refunds the whole order and closes it. The refund is idempotent at Stripe (the key is the order id), and
 * the order only moves if its state machine allows `refunded` from where it is. Returns false when the order
 * was already refunded.
 */
export async function refundOrder(env: Env, orderId: string, actor: Actor, reason: RefundReason, at?: string): Promise<boolean> {
  const order = await loadOrder(env.DB, orderId);
  if (!order) throw new RefundNotAllowedError("unknown order");
  if (order.status === "refunded") {
    await sendOrderEmail(env, order, "refund", { kind: "refund", amountCents: order.totalCents, reason }, at);
    return false;
  }
  if (!isOrderStatus(order.status) || !canTransition(order.status, "refunded")) throw new RefundNotAllowedError(`an order that is ${order.status} cannot be refunded here`);

  let ref: string;
  if (paymentsMode(env).mode === "fake") {
    ref = `fake_re_${order.id}`;
  } else {
    if (!order.paymentIntentId) throw new RefundNotAllowedError("the order has no payment to refund");
    const refund = await stripeClient(env).refunds.create({ payment_intent: order.paymentIntentId, reason: "requested_by_customer", metadata: { order: order.number } }, { idempotencyKey: `refund-${order.id}` });
    ref = refund.id;
  }
  await recordEvent(env.DB, {
    orderId: order.id,
    key: "refund-issued",
    type: "refund_issued",
    actor,
    at,
    detail: { amountCents: order.totalCents, currency: order.currency, reference: ref, reason },
  });
  await recordEvent(env.DB, { orderId: order.id, key: "refunded", type: "status_changed", actor, at, from: order.status, to: "refunded", detail: { reason } });
  // A vendor order that is already placed is not cancelled by the refund. The operator must cancel it.
  const open = await env.DB.prepare("SELECT vendor_order_ref AS ref FROM fulfillments WHERE order_id = ?1 AND status IN ('placed', 'confirmed')").bind(order.id).all<{ ref: string }>();
  if (open.results.length > 0) {
    await openOperatorTask(env, order, "cancel-vendor-order", { kind: "cancel_vendor_order", title: `Cancel the vendor order for refunded ${order.number}`, detail: { vendorOrderRefs: open.results.map((r) => r.ref) } }, at);
  }
  await env.DB.prepare("UPDATE fulfillments SET status = 'cancelled' WHERE order_id = ?1 AND status IN ('placed', 'confirmed')").bind(order.id).run();
  await sendOrderEmail(env, (await loadOrder(env.DB, order.id)) ?? order, "refund", { kind: "refund", amountCents: order.totalCents, reason }, at);
  return true;
}
