import type { OrderRow } from "../orders/lifecycle";
import { UnknownAdapterError, type AdapterRegistry } from "./adapters/registry";
import type { PaymentPolicy } from "../../shared/orders/auto-pay.ts";
import { APPROVE_PAYMENT_TASK_KIND, AWAITING_APPROVAL, PLACE_BY_HAND_TASK_KIND, VendorNotConfiguredError, type OperatorTaskDraft, type PlaceOrderRequest, type PlaceOrderResult } from "./adapters/types";
import { recordEvent } from "../orders/events";
import { openOperatorTask } from "../orders/lifecycle";

// OF-03: the vendor router. For each order line it tries the variant's offers, primary first and then the
// fallbacks, and calls the adapter chosen for each offer. It knows nothing about what an adapter does.

interface OfferRow {
  id: string;
  vendor_id: string;
  vendor_name: string;
  priority: number;
  adapter: string;
  adapter_config: string;
  vendor_sku: string;
  cost_cents: number;
  currency: string;
  auto_pay: number;
  auto_pay_limit_cents: number;
  auto_pay_limit_currency: string;
}

interface ItemRow {
  id: string;
  variant_id: string;
  sku: string;
  title: string;
  variant_title: string;
  quantity: number;
}

export interface LineFailure {
  itemId: string;
  title: string;
  /** Why no offer took the line. */
  reason: string;
  detail?: string | undefined;
  task: OperatorTaskDraft;
}

export interface RoutingOutcome {
  placed: string[];
  failed: LineFailure[];
  /** Lines a person is placing by hand (assisted offers); the vendor cannot confirm them until the operator has. */
  handedToOperator: string[];
}

/** The reference a hand-placed line carries until the operator records the real one. */
export const PENDING_VENDOR_REF = "pending";
/** A line waits on the operator, not the vendor, while a person is placing it or has not yet approved paying for it (OF-05). */
export const WAITING_ON_OPERATOR_SQL = `(f.vendor_order_ref = '${PENDING_VENDOR_REF}' OR f.payment_method = '${AWAITING_APPROVAL}')`;

export async function loadOffers(db: D1Database, variantId: string): Promise<OfferRow[]> {
  const rows = await db
    .prepare(
      `SELECT o.id, o.vendor_id, v.name AS vendor_name, o.priority, o.adapter, o.adapter_config, o.vendor_sku, o.cost_cents, o.currency,
              v.auto_pay, v.auto_pay_limit_cents, v.auto_pay_limit_currency
       FROM vendor_offers o JOIN vendors v ON v.id = o.vendor_id
       WHERE o.variant_id = ?1 AND o.active = 1 AND v.active = 1 ORDER BY o.priority, o.id`,
    )
    .bind(variantId)
    .all<OfferRow>();
  return rows.results;
}

/** The vendor's payment rules, for the adapter to apply (OF-05). */
export function paymentPolicy(offer: OfferRow, approved: boolean): PaymentPolicy {
  return { autoPay: offer.auto_pay === 1, limitCents: offer.auto_pay_limit_cents, limitCurrency: offer.auto_pay_limit_currency, approved };
}

function placeRequest(order: OrderRow, item: ItemRow, offer: OfferRow, attempt: number, approved: boolean): PlaceOrderRequest {
  const config = JSON.parse(offer.adapter_config) as Record<string, unknown>;
  return {
    idempotencyKey: `${order.number}-${item.id}-${offer.id}`,
    orderNumber: order.number,
    attempt,
    item: { sku: item.sku, vendorSku: offer.vendor_sku, title: item.title, variantTitle: item.variant_title, quantity: item.quantity },
    shipTo: JSON.parse(order.shippingAddress) as PlaceOrderRequest["shipTo"],
    offer: { id: offer.id, vendorId: offer.vendor_id, vendorName: offer.vendor_name, costCents: offer.cost_cents, currency: offer.currency, config },
    payment: paymentPolicy(offer, approved),
  };
}

/** Places every line that has no fulfillment yet. Safe to call again for the lines that failed. */
export async function routeOrder(
  env: Env,
  registry: AdapterRegistry,
  order: OrderRow,
  attempt: number,
  at: string,
): Promise<RoutingOutcome> {
  const db = env.DB;
  const items = (
    await db
      .prepare(
        `SELECT i.id, i.variant_id, i.sku, i.title, i.variant_title, i.quantity FROM order_items i
         WHERE i.order_id = ?1 AND NOT EXISTS (SELECT 1 FROM fulfillments f WHERE f.order_item_id = i.id) ORDER BY i.id`,
      )
      .bind(order.id)
      .all<ItemRow>()
  ).results;

  const outcome: RoutingOutcome = { placed: [], failed: [], handedToOperator: [] };
  for (const item of items) {
    const offers = await loadOffers(db, item.variant_id);
    let failure: Omit<LineFailure, "itemId" | "title"> | null = {
      reason: "no_offer",
      detail: "No active vendor offer for this item",
      task: { kind: "no_vendor_offer", title: `No vendor offer for ${item.title}`, detail: { sku: item.sku } },
    };
    for (const offer of offers) {
      let result: PlaceOrderResult;
      try {
        const adapter = registry.create(offer.adapter, JSON.parse(offer.adapter_config) as Record<string, unknown>, env);
        result = await adapter.placeOrder(placeRequest(order, item, offer, attempt, false));
      } catch (error) {
        if (error instanceof VendorNotConfiguredError) {
          result = { status: "needs_operator", task: { kind: "adapter_unavailable", title: `${offer.vendor_name}: ${error.message}`, detail: { offer: offer.id } } };
        } else if (error instanceof UnknownAdapterError) {
          result = { status: "needs_operator", task: { kind: "adapter_unavailable", title: `${offer.vendor_name}: no adapter "${offer.adapter}" is available yet`, detail: { offer: offer.id } } };
        } else {
          throw error;
        }
      }

      if (result.status === "placed") {
        await db
          .prepare(
            `INSERT OR IGNORE INTO fulfillments (id, order_id, order_item_id, vendor_offer_id, status, vendor_order_ref, cost_cents, currency, placed_at, payment_method)
             VALUES (?1, ?2, ?3, ?4, 'placed', ?5, ?6, ?7, ?8, ?9)`,
          )
          .bind(`ful_${item.id}`, order.id, item.id, offer.id, result.vendorOrderRef, result.costCents, result.currency, at, result.paidBy ? "account_balance" : null)
          .run();
        await recordEvent(db, {
          orderId: order.id,
          key: `placed:${item.id}`,
          type: "vendor_placed",
          actor: { kind: "vendor", id: offer.vendor_id },
          at,
          detail: { sku: item.sku, vendor: offer.vendor_name, vendorOrderRef: result.vendorOrderRef, costCents: result.costCents, currency: result.currency, ...(offer.priority > 0 ? { fallback: true } : {}), ...(result.paidBy ? { paidBy: result.paidBy } : {}) },
        });
        outcome.placed.push(item.id);
        failure = null;
        break;
      }
      if (result.status === "needs_operator" && result.task.kind === APPROVE_PAYMENT_TASK_KIND) {
        // OF-05: the vendor has not been paid, and will not be until the operator approves it. The line is
        // recorded as placed and waits, like a line a person places by hand.
        const ref = typeof result.task.detail.vendorOrderRef === "string" ? result.task.detail.vendorOrderRef : PENDING_VENDOR_REF;
        await db
          .prepare(
            `INSERT OR IGNORE INTO fulfillments (id, order_id, order_item_id, vendor_offer_id, status, vendor_order_ref, cost_cents, currency, placed_at, payment_method)
             VALUES (?1, ?2, ?3, ?4, 'placed', ?5, ?6, ?7, ?8, ?9)`,
          )
          .bind(`ful_${item.id}`, order.id, item.id, offer.id, ref, Number(result.task.detail.amountCents ?? offer.cost_cents), String(result.task.detail.currency ?? offer.currency), at, AWAITING_APPROVAL)
          .run();
        // One task per round, so a line the operator declined and the router tried again gets a new question.
        await openOperatorTask(env, order, `approve-${item.id}-${attempt}`, { ...result.task, detail: { ...result.task.detail, itemId: item.id, fulfillmentId: `ful_${item.id}`, offerId: offer.id, vendorId: offer.vendor_id, vendorOrderRef: ref } }, at);
        outcome.placed.push(item.id);
        outcome.handedToOperator.push(item.id);
        failure = null;
        break;
      }
      if (result.status === "needs_operator" && result.task.kind === PLACE_BY_HAND_TASK_KIND) {
        // A person places this line. It counts as placed; the vendor reference and the real cost come when
        // the operator completes the task (OF-04: nothing is bought unattended).
        await db
          .prepare(
            `INSERT OR IGNORE INTO fulfillments (id, order_id, order_item_id, vendor_offer_id, status, vendor_order_ref, cost_cents, currency, placed_at)
             VALUES (?1, ?2, ?3, ?4, 'placed', ?5, ?6, ?7, ?8)`,
          )
          .bind(`ful_${item.id}`, order.id, item.id, offer.id, PENDING_VENDOR_REF, offer.cost_cents, offer.currency, at)
          .run();
        await openOperatorTask(env, order, `place-${item.id}`, { ...result.task, detail: { ...result.task.detail, itemId: item.id, fulfillmentId: `ful_${item.id}`, offerId: offer.id, vendorId: offer.vendor_id } }, at);
        outcome.placed.push(item.id);
        outcome.handedToOperator.push(item.id);
        failure = null;
        break;
      }
      if (result.status === "rejected") {
        await recordEvent(db, {
          orderId: order.id,
          key: `rejected:${item.id}:${offer.id}:${attempt}`,
          type: "vendor_rejected",
          actor: { kind: "vendor", id: offer.vendor_id },
          at,
          detail: { sku: item.sku, vendor: offer.vendor_name, reason: result.reason, ...(result.detail ? { detail: result.detail } : {}) },
        });
        failure = {
          reason: result.reason,
          detail: result.detail,
          task: { kind: `placement_${result.reason}`, title: `${offer.vendor_name} rejected ${item.title}: ${result.reason.replace(/_/g, " ")}`, detail: { sku: item.sku, ...(result.detail ? { detail: result.detail } : {}) } },
        };
        continue;
      }
      failure = { reason: "needs_operator", task: result.task };
      break;
    }
    if (failure) outcome.failed.push({ itemId: item.id, title: item.title, ...failure });
  }
  return outcome;
}

export type ApprovedPlacement = { ok: true; vendorOrderRef: string; costCents: number; currency: string } | { ok: false; message: string };

/**
 * OF-05: the operator approved paying the vendor for one line. Sends the same request again with the approval
 * set, so the adapter places and pays it (it never orders twice: its reference for the line is fixed). Records
 * the vendor reference, cost and how it was paid on the line.
 */
export async function placeApprovedLine(env: Env, registry: AdapterRegistry, order: OrderRow, fulfillmentId: string, who: string, at: string): Promise<ApprovedPlacement> {
  const line = await env.DB
    .prepare("SELECT f.id, f.order_item_id, f.vendor_offer_id, f.vendor_order_ref, f.payment_method FROM fulfillments f WHERE f.id = ?1 AND f.order_id = ?2")
    .bind(fulfillmentId, order.id)
    .first<{ id: string; order_item_id: string; vendor_offer_id: string; vendor_order_ref: string; payment_method: string | null }>();
  if (!line) return { ok: false, message: "This order line has no vendor order to pay for (the order may have been refunded)." };
  if (line.payment_method !== AWAITING_APPROVAL) return { ok: false, message: "This line is not waiting for payment approval." };
  const item = await env.DB.prepare("SELECT id, variant_id, sku, title, variant_title, quantity FROM order_items WHERE id = ?1").bind(line.order_item_id).first<ItemRow>();
  const offer = (await loadOffers(env.DB, item?.variant_id ?? "")).find((o) => o.id === line.vendor_offer_id);
  if (!item || !offer) return { ok: false, message: "The vendor offer for this line is switched off or gone. Switch it back on, or refund the order." };

  let result: PlaceOrderResult;
  try {
    result = await registry.create(offer.adapter, JSON.parse(offer.adapter_config) as Record<string, unknown>, env).placeOrder(placeRequest(order, item, offer, 1, true));
  } catch (error) {
    if (error instanceof VendorNotConfiguredError || error instanceof UnknownAdapterError) return { ok: false, message: error.message };
    console.error("approved payment failed", { order: order.number, error: String(error) });
    return { ok: false, message: "The vendor did not answer. Nothing was paid twice; try again in a moment." };
  }
  if (result.status !== "placed") {
    const why = result.status === "rejected" ? `The vendor refused it: ${result.reason.replace(/_/g, " ")}${result.detail ? ` (${result.detail})` : ""}.` : `The vendor needs something else first: ${result.task.title}.`;
    return { ok: false, message: why };
  }
  await env.DB
    .prepare("UPDATE fulfillments SET vendor_order_ref = ?2, cost_cents = ?3, currency = ?4, payment_method = 'account_balance' WHERE id = ?1")
    .bind(line.id, result.vendorOrderRef, result.costCents, result.currency)
    .run();
  await recordEvent(env.DB, {
    orderId: order.id,
    key: `placed:${item.id}`,
    type: "vendor_placed",
    actor: { kind: "operator", id: who },
    at,
    detail: { sku: item.sku, vendor: offer.vendor_name, vendorOrderRef: result.vendorOrderRef, costCents: result.costCents, currency: result.currency, paidBy: "operator_approved", ...(offer.priority > 0 ? { fallback: true } : {}) },
  });
  return { ok: true, vendorOrderRef: result.vendorOrderRef, costCents: result.costCents, currency: result.currency };
}
