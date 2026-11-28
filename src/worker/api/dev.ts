import { desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { createDb } from "../../db/client";
import { emailOutbox, orders } from "../../db/schema";
import { overrideAllowed } from "../brand/resolve";

// The email outbox viewer's data. Outside development and test this route does not exist.
export const devApi = new Hono<{ Bindings: Env }>();

devApi.get("/outbox", async (c) => {
  if (!overrideAllowed(c.env.APP_ENV)) return c.json({ error: "not_found" }, 404);
  const rows = await createDb(c.env.DB).select().from(emailOutbox).orderBy(desc(emailOutbox.createdAt)).limit(50);
  return c.json({
    messages: rows.map((r) => ({ id: r.id, brand: r.brandSlug, to: r.toAddress, from: r.fromName, subject: r.subject, text: r.bodyText, html: r.bodyHtml, createdAt: r.createdAt })),
  });
});

// Development and test only: plays the made-up vendor's part for one order, so the browser tests and a
// person trying the store can see an order confirmed and shipped without a real vendor. It sends the
// same events a real vendor adapter would; the workflow cannot tell the difference. Not in production.
devApi.post("/orders/:number/vendor-events", async (c) => {
  if (!overrideAllowed(c.env.APP_ENV)) return c.json({ error: "not_found" }, 404);
  const order = (await createDb(c.env.DB).select().from(orders).where(eq(orders.number, c.req.param("number").toUpperCase())).limit(1))[0];
  if (!order) return c.json({ error: "not_found" }, 404);
  const body = (await c.req.json().catch(() => ({}))) as { stage?: string };
  const stage = body.stage === "delivered" ? "delivered" : body.stage === "confirmed" ? "confirmed" : "shipped";
  const instance = await c.env.ORDER_WORKFLOW.get(order.id);
  if (stage === "confirmed" || stage === "shipped") await instance.sendEvent({ type: "vendor-confirmed", payload: {} });
  if (stage === "shipped") await instance.sendEvent({ type: "shipped", payload: { carrier: "Demo Post", trackingNumber: `DP${order.number.replace(/\D/g, "")}` } });
  if (stage === "delivered") await instance.sendEvent({ type: "delivered", payload: {} });
  return c.json({ sent: stage });
});
