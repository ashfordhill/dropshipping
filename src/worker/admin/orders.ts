import { Hono } from "hono";
import { canTransition, isOrderStatus, ORDER_STATUS_LABELS } from "../../shared/orders/state-machine.ts";
import { describeEvent } from "../../shared/orders/timeline.ts";
import { refundOrderInput } from "../../shared/admin/schemas.ts";
import { listEvents, recordEvent } from "../orders/events";
import { loadOrder, loadOrderItems, refundOrder, RefundNotAllowedError } from "../orders/lifecycle";
import type { AccessIdentity } from "./access";
import { likeTerm, listParams, parseJsonObject, sortColumn, str, zodIssues } from "./util";

type App = { Bindings: Env; Variables: { admin: AccessIdentity } };

// AD-02: orders, with their timeline from order_events, and refunds through Stripe.
export const adminOrders = new Hono<App>();

const SORTS = { createdAt: "o.created_at", number: "o.number", status: "o.status", totalCents: "o.total_cents" };

adminOrders.get("/", async (c) => {
  const p = listParams(c);
  const where: string[] = [];
  const binds: unknown[] = [];
  const status = str(p.filter.status);
  if (status) (where.push(`o.status = ?${binds.length + 1}`), binds.push(status));
  const brand = str(p.filter.brand);
  if (brand) (where.push(`o.brand_slug = ?${binds.length + 1}`), binds.push(brand));
  const q = str(p.filter.q);
  if (q) {
    where.push(`(o.number LIKE ?${binds.length + 1} ESCAPE '\\' OR o.email LIKE ?${binds.length + 1} ESCAPE '\\')`);
    binds.push(likeTerm(q));
  }
  const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const total = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM orders o ${clause}`).bind(...binds).first<{ n: number }>();
  const rows = await c.env.DB
    .prepare(
      `SELECT o.id, o.number, o.brand_slug, o.status, o.email, o.currency, o.total_cents, o.created_at,
         (SELECT COUNT(*) FROM operator_tasks t WHERE t.order_id = o.id AND t.status = 'open') AS open_tasks
       FROM orders o ${clause} ORDER BY ${sortColumn(p.sort, SORTS, "o.created_at")} ${p.order}, o.id LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`,
    )
    .bind(...binds, p.perPage, (p.page - 1) * p.perPage)
    .all<{ id: string; number: string; brand_slug: string; status: string; email: string; currency: string; total_cents: number; created_at: string; open_tasks: number }>();
  return c.json({
    total: total?.n ?? 0,
    data: rows.results.map((r) => ({ id: r.id, number: r.number, brand: r.brand_slug, status: r.status, email: r.email, currency: r.currency, totalCents: r.total_cents, createdAt: r.created_at, openTasks: r.open_tasks })),
  });
});

adminOrders.get("/:id", async (c) => {
  const order = await loadOrder(c.env.DB, c.req.param("id"));
  if (!order) return c.json({ error: "not_found" }, 404);
  const [items, events, fulfillments, tasks] = await Promise.all([
    loadOrderItems(c.env.DB, order.id),
    listEvents(c.env.DB, order.id),
    c.env.DB
      .prepare(
        `SELECT f.id, f.order_item_id, f.status, f.vendor_order_ref, f.cost_cents, f.currency, f.payment_method, f.carrier, f.tracking_number, f.placed_at, f.shipped_at, v.name AS vendor_name, o.adapter
         FROM fulfillments f JOIN vendor_offers o ON o.id = f.vendor_offer_id JOIN vendors v ON v.id = o.vendor_id WHERE f.order_id = ?1 ORDER BY f.id`,
      )
      .bind(order.id)
      .all<{ id: string; order_item_id: string; status: string; vendor_order_ref: string; cost_cents: number; currency: string; payment_method: string | null; carrier: string | null; tracking_number: string | null; placed_at: string; shipped_at: string | null; vendor_name: string; adapter: string }>(),
    c.env.DB.prepare("SELECT id, kind, title, status, created_at FROM operator_tasks WHERE order_id = ?1 ORDER BY created_at, id").bind(order.id).all<{ id: string; kind: string; title: string; status: string; created_at: string }>(),
  ]);
  const status = order.status;
  return c.json({
    data: {
      id: order.id,
      number: order.number,
      brand: order.brandSlug,
      status,
      statusLabel: isOrderStatus(status) ? ORDER_STATUS_LABELS[status] : status,
      email: order.email,
      customerName: order.customerName,
      shippingAddress: parseJsonObject(order.shippingAddress),
      currency: order.currency,
      subtotalCents: order.subtotalCents,
      shippingCents: order.shippingCents,
      discountCents: order.discountCents,
      totalCents: order.totalCents,
      createdAt: order.createdAt,
      promisedShipBy: order.promisedShipBy,
      shipByAt: order.shipByAt,
      items,
      fulfillments: fulfillments.results.map((f) => ({
        id: f.id,
        itemId: f.order_item_id,
        status: f.status,
        vendor: f.vendor_name,
        adapter: f.adapter,
        vendorOrderRef: f.vendor_order_ref,
        costCents: f.cost_cents,
        currency: f.currency,
        paymentMethod: f.payment_method,
        carrier: f.carrier,
        trackingNumber: f.tracking_number,
        placedAt: f.placed_at,
        shippedAt: f.shipped_at,
      })),
      tasks: tasks.results.map((t) => ({ id: t.id, kind: t.kind, title: t.title, status: t.status, createdAt: t.created_at })),
      events: events.map((e) => ({
        id: e.id,
        type: e.type,
        actor: e.actorId ? `${e.actorKind}: ${e.actorId}` : e.actorKind,
        text: describeEvent({ type: e.type, fromStatus: e.fromStatus, toStatus: e.toStatus, actorKind: e.actorKind, detail: e.detail, occurredAt: e.occurredAt }),
        occurredAt: e.occurredAt,
      })),
      canRefund: isOrderStatus(status) && canTransition(status, "refunded"),
    },
  });
});

// A whole-order refund through Stripe, for an order the state machine lets refund (delayed or needing
// attention). Idempotent at Stripe. Orders in other states are refused with the reason.
adminOrders.post("/:id/refund", async (c) => {
  const parsed = refundOrderInput.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_input", issues: zodIssues(parsed.error) }, 400);
  const order = await loadOrder(c.env.DB, c.req.param("id"));
  if (!order) return c.json({ error: "not_found" }, 404);
  const admin = c.get("admin");
  try {
    const refunded = await refundOrder(c.env, order.id, { kind: "operator", id: admin.email }, "could-not-fulfil");
    if (parsed.data.note) await recordEvent(c.env.DB, { orderId: order.id, key: `refund-note:${Date.now()}`, type: "operator_note", actor: { kind: "operator", id: admin.email }, detail: { note: parsed.data.note } });
    // The order is closed: its workflow has nothing left to do, and the tasks that were about it are done.
    try {
      await (await c.env.ORDER_WORKFLOW.get(order.id)).terminate();
    } catch {
      // Finished or never started.
    }
    await c.env.DB
      .prepare("UPDATE operator_tasks SET status = 'done', resolved_at = ?2, resolved_by = ?3, resolution = ?4 WHERE order_id = ?1 AND status = 'open' AND kind != 'cancel_vendor_order'")
      .bind(order.id, new Date().toISOString(), admin.email, JSON.stringify({ action: "refund" }))
      .run();
    return c.json({ ok: true, refunded });
  } catch (error) {
    if (error instanceof RefundNotAllowedError) return c.json({ error: "not_allowed", message: error.message }, 409);
    console.error("admin refund failed", { order: order.number, error: String(error) });
    return c.json({ error: "refund_failed", message: "Stripe did not accept the refund. Nothing was changed; try again." }, 502);
  }
});

