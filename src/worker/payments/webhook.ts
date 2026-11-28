import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import Stripe from "stripe";
import { z } from "zod";
import { createDb } from "../../db/client";
import { checkoutSessions, webhookEvents } from "../../db/schema";
import { createOrder, ensureConfirmation, ensureWorkflow, loadBrand, reloadOrder } from "../orders/create";
import { handleDisputeCreated } from "../support/dispute";
import { loadOrderByPaymentIntent } from "../orders/lifecycle";
import { paymentsMode } from "./mode";
import { stripeForWebhooks } from "./stripe";

// CP-03: webhooks are signature-verified and idempotent. One paid session creates exactly one order.

const address = z.object({
  line1: z.string().nullish(),
  line2: z.string().nullish(),
  city: z.string().nullish(),
  state: z.string().nullish(),
  postal_code: z.string().nullish(),
  country: z.string().nullish(),
});
const shippingDetails = z.object({ name: z.string().nullish(), address: address.nullish() });
const sessionSchema = z.object({
  id: z.string().min(1),
  payment_status: z.string(),
  currency: z.string().nullish(),
  amount_subtotal: z.number().nullish(),
  amount_total: z.number().nullish(),
  payment_intent: z.union([z.string(), z.object({ id: z.string() })]).nullish(),
  total_details: z.object({ amount_discount: z.number().nullish(), amount_shipping: z.number().nullish() }).nullish(),
  metadata: z.record(z.string(), z.string()).nullish(),
  customer_details: z.object({ email: z.string().nullish(), name: z.string().nullish(), address: address.nullish() }).nullish(),
  shipping_details: shippingDetails.nullish(),
  collected_information: z.object({ shipping_details: shippingDetails.nullish() }).nullish(),
});

export interface StripeEventLike {
  id: string;
  type: string;
  data: { object: unknown };
}

export type EventOutcome = { status: number; result: string };

const PAID_EVENTS = new Set(["checkout.session.completed", "checkout.session.async_payment_succeeded"]);

async function alreadyHandled(database: D1Database, eventId: string): Promise<boolean> {
  const row = (await createDb(database).select({ id: webhookEvents.id }).from(webhookEvents).where(eq(webhookEvents.id, eventId)).limit(1))[0];
  return Boolean(row);
}

async function markHandled(database: D1Database, event: StripeEventLike): Promise<void> {
  await createDb(database)
    .insert(webhookEvents)
    .values({ id: event.id, type: event.type, processedAt: new Date().toISOString() })
    .onConflictDoNothing();
}

/** Handles an already-verified event. Also used by the fake checkout, which has no Stripe to sign one. */
export async function processStripeEvent(env: Env, event: StripeEventLike): Promise<EventOutcome> {
  if (await alreadyHandled(env.DB, event.id)) return { status: 200, result: "duplicate" };

  // A chargeback: the operator gets a task with the evidence already gathered (Slice 10).
  if (event.type === "charge.dispute.created") {
    const outcome = await handleDisputeCreated(env, event, (intent) => loadOrderByPaymentIntent(env.DB, intent));
    if (outcome.status === 200) await markHandled(env.DB, event);
    return outcome;
  }

  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded" && event.type !== "checkout.session.expired") {
    return { status: 200, result: "ignored" };
  }
  const parsed = sessionSchema.safeParse(event.data.object);
  if (!parsed.success) {
    console.error("stripe event has an unexpected session shape", { event: event.id, type: event.type });
    return { status: 400, result: "bad_session" };
  }
  const session = parsed.data;
  const db = createDb(env.DB);
  const checkoutId = session.metadata?.checkout_id;
  const checkout = checkoutId ? (await db.select().from(checkoutSessions).where(eq(checkoutSessions.id, checkoutId)).limit(1))[0] : undefined;
  if (!checkout) {
    // One Stripe account can carry sessions this store did not create; they are not ours to turn into orders.
    console.error("stripe session has no checkout record; ignored", { event: event.id, session: session.id });
    return { status: 200, result: "unknown_session" };
  }

  if (event.type === "checkout.session.expired") {
    // A session that already completed stays complete.
    await db.update(checkoutSessions).set({ status: "expired" }).where(and(eq(checkoutSessions.id, checkout.id), eq(checkoutSessions.status, "open")));
    await markHandled(env.DB, event);
    return { status: 200, result: "expired" };
  }

  if (!PAID_EVENTS.has(event.type)) return { status: 200, result: "ignored" };
  if (session.payment_status !== "paid") {
    // A delayed payment method: the order waits for checkout.session.async_payment_succeeded.
    await markHandled(env.DB, event);
    return { status: 200, result: "unpaid" };
  }

  // What was paid must match what the server priced when it opened the session. Nothing from the
  // browser or the event decides what was bought (CT-02).
  const discount = session.total_details?.amount_discount ?? 0;
  const shipping = session.total_details?.amount_shipping ?? checkout.shippingCents;
  const expectedTotal = checkout.subtotalCents + checkout.shippingCents - discount;
  const mismatch =
    (checkout.stripeSessionId !== null && checkout.stripeSessionId !== session.id) ||
    session.currency?.toLowerCase() !== checkout.currency.toLowerCase() ||
    session.amount_subtotal !== checkout.subtotalCents ||
    shipping !== checkout.shippingCents ||
    discount < 0 ||
    discount > checkout.subtotalCents ||
    session.amount_total !== expectedTotal;
  if (mismatch) {
    console.error("paid session does not match the server-side checkout record; no order created", { event: event.id, session: session.id, checkout: checkout.id });
    return { status: 400, result: "amount_mismatch" };
  }

  const brand = await loadBrand(env.DB, checkout.brandSlug);
  if (!brand) {
    console.error("brand for a paid session cannot be loaded", { event: event.id, brand: checkout.brandSlug });
    return { status: 500, result: "brand_missing" };
  }
  const ship = session.shipping_details ?? session.collected_information?.shipping_details ?? null;
  const addr = ship?.address ?? session.customer_details?.address ?? null;
  const email = session.customer_details?.email;
  if (!email) {
    console.error("paid session has no customer email", { event: event.id, session: session.id });
    return { status: 400, result: "no_email" };
  }
  const name = (ship?.name ?? session.customer_details?.name ?? "").trim() || "Customer";

  const { order, created } = await createOrder(env.DB, brand, checkout, {
    stripeSessionId: session.id,
    email,
    name,
    address: {
      name,
      line1: addr?.line1 ?? "",
      ...(addr?.line2 ? { line2: addr.line2 } : {}),
      city: addr?.city ?? "",
      state: addr?.state ?? "",
      postalCode: addr?.postal_code ?? "",
      country: addr?.country ?? "US",
    },
    discountCents: discount,
    totalCents: expectedTotal,
    paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id,
  });
  await ensureWorkflow(env, order);
  await ensureConfirmation(env, brand, (await reloadOrder(env.DB, order.id)) ?? order, checkout.origin);
  await markHandled(env.DB, event);
  return { status: 200, result: created ? "created" : "duplicate_session" };
}

export const webhooks = new Hono<{ Bindings: Env }>();

// While a site sits behind Cloudflare Access this path gets an Access bypass; the signature check protects it.
webhooks.post("/stripe", async (c) => {
  if (paymentsMode(c.env).mode !== "stripe") return c.json({ error: "not_found" }, 404);
  const secret = c.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    console.error("STRIPE_WEBHOOK_SECRET is not set; webhook refused");
    return c.json({ error: "webhook_not_configured" }, 503);
  }
  const signature = c.req.header("stripe-signature");
  if (!signature) return c.json({ error: "bad_signature" }, 400);
  const body = await c.req.text();
  let event: Stripe.Event;
  try {
    event = await stripeForWebhooks().webhooks.constructEventAsync(body, signature, secret, undefined, Stripe.createSubtleCryptoProvider());
  } catch {
    return c.json({ error: "bad_signature" }, 400);
  }
  const outcome = await processStripeEvent(c.env, event);
  return c.json({ received: outcome.status === 200, result: outcome.result }, outcome.status as 200 | 400 | 500);
});
