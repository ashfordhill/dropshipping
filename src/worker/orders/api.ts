import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { createDb } from "../../db/client";
import { orderItems, orders } from "../../db/schema";
import { z } from "zod";
import { lookupRequestSchema, type OrderLookupResult } from "../../shared/checkout/types.ts";
import { customerTimeline } from "../../shared/orders/timeline.ts";
import { overrideAllowed, resolveBrand } from "../brand/resolve";
import { cancelByCustomer, keepWaiting, type ActionResult } from "./actions";
import { listEvents } from "./events";

export const ordersApi = new Hono<{ Bindings: Env }>();

ordersApi.use("*", async (c, next) => {
  await next();
  c.header("cache-control", "no-store");
  c.header("vary", "host");
});

function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

// OF-07: customers see their order's status and tracking with the order number and email (NG-02: no
// accounts). The answer for a wrong number, a wrong email and another brand's order is the same, so the
// lookup cannot be used to find out which numbers or emails exist, and it is rate-limited per client.
ordersApi.post("/lookup", async (c) => {
  const key = c.req.header("cf-connecting-ip") ?? "unknown";
  const limiter = c.env.LOOKUP_LIMITER;
  if (!limiter) {
    console.error("LOOKUP_LIMITER binding is missing; order lookup refused");
    return c.json({ error: "unavailable" }, 503);
  }
  const { success } = await limiter.limit({ key });
  if (!success) return c.json({ error: "rate_limited" }, 429, { "retry-after": "60" });

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid_request" }, 400);
  }
  const parsed = lookupRequestSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid_request" }, 400);

  const brand = await resolveBrand(c.env.DB, c.req.raw, { allowOverride: overrideAllowed(c.env.APP_ENV) });
  const db = createDb(c.env.DB);
  const number = parsed.data.orderNumber.toUpperCase();
  const email = parsed.data.email.toLowerCase();
  const order = (await db.select().from(orders).where(and(eq(orders.number, number), eq(orders.brandSlug, brand.slug))).limit(1))[0];
  if (!order || order.email !== email) return c.json({ error: "not_found" }, 404);

  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.id));
  const result: OrderLookupResult = {
    number: order.number,
    status: order.status,
    placedAt: order.createdAt,
    currency: order.currency,
    items: items.map((i) => ({ title: i.title, variantTitle: i.variantTitle, quantity: i.quantity, unitPriceCents: i.unitPriceCents })),
    subtotalCents: order.subtotalCents,
    shippingCents: order.shippingCents,
    discountCents: order.discountCents,
    totalCents: order.totalCents,
    tracking: [],
    timeline: [],
  };
  const events = await listEvents(c.env.DB, order.id);
  result.timeline = customerTimeline(events, order.createdAt);
  const fulfilled = await c.env.DB
    .prepare("SELECT DISTINCT carrier, tracking_number AS number, note FROM fulfillments WHERE order_id = ?1 AND tracking_number IS NOT NULL ORDER BY shipped_at, tracking_number")
    .bind(order.id)
    .all<{ carrier: string; number: string; note: string | null }>();
  result.tracking = fulfilled.results.map((t) => ({ carrier: t.carrier, number: t.number, ...(t.note ? { note: t.note } : {}) }));
  // A replacement the operator sent after a problem report (Slice 10) is tracked beside the first parcel.
  for (const e of events) {
    if (e.type === "reshipment_ordered" && typeof e.detail.trackingNumber === "string") {
      result.tracking.push({ carrier: typeof e.detail.carrier === "string" ? e.detail.carrier : "Carrier", number: e.detail.trackingNumber, note: "Replacement" });
    }
  }
  if (order.status === "late") {
    const notice = events.filter((e) => e.type === "delay_notice_sent").at(-1);
    if (notice && typeof notice.detail.revisedShipBy === "string") result.expectedShipBy = notice.detail.revisedShipBy;
  }
  return c.json(result);
});

// OF-06: the links in a delay notice. The secret in the link is the proof, so these answer "not found" for
// a wrong order number or token alike, and share the lookup's rate limit.
const actionSchema = z.object({ orderNumber: z.string().trim().min(3).max(30), token: z.string().min(16).max(100) });

for (const [path, act] of [["/cancel", cancelByCustomer], ["/keep", keepWaiting]] as const) {
  ordersApi.post(path, async (c) => {
    const limiter = c.env.LOOKUP_LIMITER;
    if (!limiter) return c.json({ error: "unavailable" }, 503);
    const { success } = await limiter.limit({ key: c.req.header("cf-connecting-ip") ?? "unknown" });
    if (!success) return c.json({ error: "rate_limited" }, 429, { "retry-after": "60" });
    const parsed = actionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const brand = await resolveBrand(c.env.DB, c.req.raw, { allowOverride: overrideAllowed(c.env.APP_ENV) });
    const order = (await createDb(c.env.DB).select().from(orders).where(and(eq(orders.number, parsed.data.orderNumber.toUpperCase()), eq(orders.brandSlug, brand.slug))).limit(1))[0];
    if (!order) return c.json({ error: "not_found" }, 404);
    const result: ActionResult = await act(c.env, order, parsed.data.token);
    if (result === "bad_token") return c.json({ error: "not_found" }, 404);
    if (result === "not_allowed") return c.json({ error: "not_allowed" }, 409);
    return c.json({ result });
  });
}

// The success page asks for the order behind a Stripe session. The session id is an unguessable
// token, and the answer is only the order number and a masked email.
ordersApi.get("/by-session", async (c) => {
  const sessionId = c.req.query("session_id") ?? "";
  if (sessionId.length < 8 || sessionId.length > 200) return c.json({ error: "not_found" }, 404);
  const brand = await resolveBrand(c.env.DB, c.req.raw, { allowOverride: overrideAllowed(c.env.APP_ENV) });
  const order = (
    await createDb(c.env.DB)
      .select({ number: orders.number, email: orders.email })
      .from(orders)
      .where(and(eq(orders.stripeSessionId, sessionId), eq(orders.brandSlug, brand.slug)))
      .limit(1)
  )[0];
  if (!order) return c.json({ error: "not_found" }, 404);
  return c.json({ number: order.number, maskedEmail: maskEmail(order.email) });
});
