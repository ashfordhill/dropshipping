import type { AdapterRegistry } from "./adapters/registry";
import { defaultRegistry } from "./adapters/registry";
import type { VendorStatusUpdate } from "./adapters/types";
import { WAITING_ON_OPERATOR_SQL } from "./router";
import { recordEvent } from "../orders/events";
import { loadOrder, openOperatorTask } from "../orders/lifecycle";

// Slice 9: what an API vendor says about an order (a poll or a webhook) becomes the same events a person or the
// mock adapter would send the workflow (OF-03), so the workflow cannot tell them apart. The cron job polls
// the vendors for tracking (BUILD_PLAN Slice 9); BuckyDrop's webhook gets there sooner.

/** The adapters that report on their own; the rest are driven by the operator or by a script. */
export const API_ADAPTERS = ["cj", "buckydrop"] as const;

export interface LineRow {
  id: string;
  order_id: string;
  order_item_id: string;
  vendor_order_ref: string;
  status: string;
  vendor_status: string | null;
}

const RANK: Record<string, number> = { confirmed: 1, shipped: 2, delivered: 3 };

/** Applies one vendor report to one order line. Returns true if it moved anything. */
export async function applyVendorUpdate(env: Env, line: LineRow, update: VendorStatusUpdate): Promise<boolean> {
  const db = env.DB;
  const order = await loadOrder(db, line.order_id);
  if (!order || order.status === "refunded" || order.status === "delivered") return false;
  const item = await db.prepare("SELECT sku, title FROM order_items WHERE id = ?1").bind(line.order_item_id).first<{ sku: string; title: string }>();
  if (!item) return false;

  if (update.status === "cancelled") {
    if (line.vendor_status === "cancelled") return false;
    // The vendor will not send it. The operator decides: another vendor, or a refund.
    await openOperatorTask(env, order, `vendor-cancelled-${line.order_item_id}`, { kind: "vendor_order_cancelled", title: `The vendor cancelled ${item.title} for ${order.number}`, detail: { vendorOrderRef: line.vendor_order_ref, ...(update.note ? { note: update.note } : {}) } });
    await db.prepare("UPDATE fulfillments SET vendor_status = 'cancelled' WHERE id = ?1").bind(line.id).run();
    return true;
  }
  const reached = RANK[update.status] ?? 0;
  if (reached === 0 || reached <= (RANK[line.vendor_status ?? ""] ?? 0)) return false;

  const instance = await env.ORDER_WORKFLOW.get(order.id);
  // Lines this report is not about: have they all reached each stage? (Only API lines report this way.)
  const lines = (
    await db
      .prepare(
        `SELECT f.id, f.status, f.vendor_status, o.adapter, ${WAITING_ON_OPERATOR_SQL} AS waiting FROM fulfillments f JOIN vendor_offers o ON o.id = f.vendor_offer_id
         WHERE f.order_id = ?1 AND f.status != 'cancelled'`,
      )
      .bind(order.id)
      .all<{ id: string; status: string; vendor_status: string | null; adapter: string; waiting: number }>()
  ).results.map((l) => (l.id === line.id ? { ...l, vendor_status: update.status } : l));
  const apiLines = lines.filter((l) => (API_ADAPTERS as readonly string[]).includes(l.adapter));
  const waiting = lines.some((l) => l.waiting === 1 && l.status === "placed");

  // 1. The order is confirmed once every API line is, and nothing waits on the operator.
  const confirmedBefore = await db.prepare("SELECT 1 AS x FROM order_events WHERE order_id = ?1 AND key = 'api-confirmed'").bind(order.id).first();
  if (!confirmedBefore && !waiting && apiLines.every((l) => (RANK[l.vendor_status ?? ""] ?? 0) >= 1) && (order.status === "awaitingVendor" || order.status === "needsAttention")) {
    // The vendor did not confirm in time and the order is waiting on an operator: retry, then confirm.
    if (order.status === "needsAttention") await instance.sendEvent({ type: "operator-resolved", payload: { action: "retry" } });
    await instance.sendEvent({ type: "vendor-confirmed", payload: {} });
    await recordEvent(db, { orderId: order.id, key: "api-confirmed", type: "vendor_confirmation_received", actor: { kind: "vendor" }, detail: { vendorOrderRef: line.vendor_order_ref } });
  }
  // 2. A shipped line is one parcel, with its tracking.
  if (reached >= 2 && update.trackingNumber && (RANK[line.vendor_status ?? ""] ?? 0) < 2) {
    await instance.sendEvent({ type: "shipped", payload: { carrier: update.carrier ?? "Carrier", trackingNumber: update.trackingNumber, skus: [item.sku] } });
  }
  // 3. Delivered, once every API line is.
  if (reached >= 3 && apiLines.every((l) => (RANK[l.vendor_status ?? ""] ?? 0) >= 3)) await instance.sendEvent({ type: "delivered", payload: {} });

  await db.prepare("UPDATE fulfillments SET vendor_status = ?2 WHERE id = ?1").bind(line.id, update.status).run();
  return true;
}

export interface SyncSummary {
  checked: number;
  updated: number;
  errors: number;
}

/** The cron job: asks each API vendor where its open orders are. A failure on one order never stops the rest. */
export async function syncTracking(env: Env, registry: AdapterRegistry = defaultRegistry(), limit = 40): Promise<SyncSummary> {
  const rows = await env.DB
    .prepare(
      `SELECT f.id, f.order_id, f.order_item_id, f.vendor_order_ref, f.status, f.vendor_status, o.adapter, o.adapter_config
       FROM fulfillments f JOIN vendor_offers o ON o.id = f.vendor_offer_id JOIN orders r ON r.id = f.order_id
       WHERE o.adapter IN ('cj', 'buckydrop') AND f.status IN ('placed', 'confirmed', 'shipped') AND NOT ${WAITING_ON_OPERATOR_SQL}
         AND (f.vendor_status IS NULL OR f.vendor_status NOT IN ('delivered', 'cancelled'))
         AND r.status IN ('awaitingVendor', 'vendorConfirmed', 'late', 'shipped', 'needsAttention')
       ORDER BY f.placed_at LIMIT ?1`,
    )
    .bind(limit)
    .all<LineRow & { adapter: string; adapter_config: string }>();

  const summary: SyncSummary = { checked: 0, updated: 0, errors: 0 };
  const adapters = new Map<string, ReturnType<AdapterRegistry["create"]> | null>();
  for (const row of rows.results) {
    summary.checked += 1;
    try {
      // One adapter per vendor API: getStatus does not depend on the offer's settings.
      if (!adapters.has(row.adapter)) {
        try {
          adapters.set(row.adapter, registry.create(row.adapter, JSON.parse(row.adapter_config) as Record<string, unknown>, env));
        } catch {
          adapters.set(row.adapter, null); // credentials not set: nothing to poll
        }
      }
      const adapter = adapters.get(row.adapter);
      if (!adapter?.getStatus) continue;
      if (await applyVendorUpdate(env, row, await adapter.getStatus(row.vendor_order_ref))) summary.updated += 1;
    } catch (error) {
      summary.errors += 1;
      console.error("tracking sync failed for one order line", { line: row.id, error: String(error) });
    }
  }
  return summary;
}
