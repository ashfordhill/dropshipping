import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { createDb } from "../../db/client";
import { checkoutSessions } from "../../db/schema";
import { NEUTRAL_BRAND } from "../../shared/brand/neutral.ts";
import { cartRequestSchema, fakeCompleteSchema, type FakeCheckoutView } from "../../shared/checkout/types.ts";
import { overrideAllowed, resolveBrand } from "../brand/resolve";
import { paymentsMode } from "../payments/mode";
import { limitBy } from "../rate-limit";
import { PaymentsConfigError, createStripeSession } from "../payments/stripe";
import { processStripeEvent } from "../payments/webhook";
import { MixedCurrencyError, quoteCart } from "./pricing";
import { loadBrand } from "../orders/create";

// POST /api/checkout opens a Stripe-hosted session (CP-01). Every price is computed here from the
// catalog (CT-02); the request carries only variant ids and quantities.

export const checkoutApi = new Hono<{ Bindings: Env }>();

checkoutApi.use("*", async (c, next) => {
  await next();
  c.header("cache-control", "no-store");
  c.header("vary", "host");
});

async function readCart(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return null;
  }
  const parsed = cartRequestSchema.safeParse(body);
  return parsed.success ? parsed.data.items : null;
}

// Prices a cart for display. Same function as checkout, so the cart page and Stripe never disagree.
checkoutApi.post("/cart/quote", async (c) => {
  const items = await readCart(c.req.raw);
  if (!items) return c.json({ error: "invalid_request" }, 400);
  const brand = await resolveBrand(c.env.DB, c.req.raw, { allowOverride: overrideAllowed(c.env.APP_ENV) });
  try {
    const { items: _items, ...quote } = await quoteCart(c.env.DB, brand.slug, items);
    return c.json(quote);
  } catch (error) {
    if (error instanceof MixedCurrencyError) return c.json({ error: "mixed_currency" }, 400);
    throw error;
  }
});

checkoutApi.post("/checkout", async (c) => {
  const limited = await limitBy(c, "CHECKOUT_LIMITER");
  if (limited) return limited;
  const mode = paymentsMode(c.env);
  if (mode.mode === "blocked") {
    console.error("checkout refused", { reason: mode.reason });
    return c.json({ error: "payments_unavailable" }, 503);
  }
  const requested = await readCart(c.req.raw);
  if (!requested) return c.json({ error: "invalid_request" }, 400);

  const url = new URL(c.req.url);
  const allowOverride = overrideAllowed(c.env.APP_ENV);
  const brand = await resolveBrand(c.env.DB, c.req.raw, { allowOverride });
  if (brand.slug === NEUTRAL_BRAND.slug) return c.json({ error: "unknown_brand" }, 404);

  let quote;
  try {
    quote = await quoteCart(c.env.DB, brand.slug, requested);
  } catch (error) {
    if (error instanceof MixedCurrencyError) return c.json({ error: "mixed_currency" }, 400);
    throw error;
  }
  // Never sell part of a cart silently: the shopper reviews the cart again first.
  if (quote.items.length === 0 || quote.unavailable.length > 0) {
    return c.json({ error: "items_unavailable", unavailable: quote.unavailable }, 409);
  }

  const checkoutId = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);
  const db = createDb(c.env.DB);
  await db.insert(checkoutSessions).values({
    id: checkoutId,
    brandSlug: brand.slug,
    origin: url.origin,
    currency: quote.currency,
    subtotalCents: quote.subtotalCents,
    shippingCents: quote.shipping.amountCents,
    items: JSON.stringify(
      quote.items.map((i) => ({
        variantId: i.variantId,
        sku: i.sku,
        productSlug: i.productSlug,
        title: i.title,
        variantTitle: i.variantTitle,
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
      })),
    ),
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  });

  const returnQuery = allowOverride && url.searchParams.get("brand") ? `brand=${encodeURIComponent(brand.slug)}` : "";

  if (mode.mode === "fake") {
    await db.update(checkoutSessions).set({ stripeSessionId: `fake_cs_${checkoutId}` }).where(eq(checkoutSessions.id, checkoutId));
    return c.json({ url: `/checkout/fake/${checkoutId}${returnQuery ? `?${returnQuery}` : ""}` });
  }

  try {
    const session = await createStripeSession(c.env, {
      checkoutId,
      brand,
      origin: url.origin,
      returnQuery,
      currency: quote.currency,
      lines: quote.items.map((i) => ({
        title: i.title,
        variantTitle: i.variantTitle,
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
        // Stripe fetches images itself, so only public https addresses are sent.
        imageUrl: i.image && url.protocol === "https:" ? `${url.origin}${i.image.url}` : undefined,
      })),
      shipping: quote.shipping,
      deliveryDays: quote.deliveryDays,
    });
    if (!session.url) throw new Error("Stripe returned no checkout URL");
    await db.update(checkoutSessions).set({ stripeSessionId: session.id }).where(eq(checkoutSessions.id, checkoutId));
    return c.json({ url: session.url });
  } catch (error) {
    // Never log request bodies or keys; the message of a Stripe error holds neither.
    console.error("could not open a Stripe checkout session", { checkout: checkoutId, config: error instanceof PaymentsConfigError, error: error instanceof Error ? error.message : "unknown" });
    await db.delete(checkoutSessions).where(eq(checkoutSessions.id, checkoutId));
    return c.json({ error: "payments_unavailable" }, 502);
  }
});

// ---- Fake checkout (PAYMENTS_MODE=fake; development and test only, CP-04) ----

function fakeOnly(env: Env): boolean {
  return paymentsMode(env).mode === "fake";
}

async function fakeRecord(env: Env, id: string) {
  const record = (await createDb(env.DB).select().from(checkoutSessions).where(eq(checkoutSessions.id, id)).limit(1))[0];
  if (!record) return null;
  if (record.status === "open" && Date.parse(record.expiresAt) < Date.now()) {
    await createDb(env.DB).update(checkoutSessions).set({ status: "expired" }).where(eq(checkoutSessions.id, id));
    return { ...record, status: "expired" as const };
  }
  return record;
}

checkoutApi.get("/checkout/fake/:id", async (c) => {
  if (!fakeOnly(c.env)) return c.json({ error: "not_found" }, 404);
  const record = await fakeRecord(c.env, c.req.param("id"));
  if (!record) return c.json({ error: "not_found" }, 404);
  const brand = await loadBrand(c.env.DB, record.brandSlug);
  const items = JSON.parse(record.items) as { title: string; variantTitle: string; quantity: number; unitPriceCents: number }[];
  const view: FakeCheckoutView = {
    id: record.id,
    status: record.status,
    brandName: brand?.checkout.displayName ?? "Store",
    currency: record.currency,
    lines: items.map((i) => ({ title: i.title, variantTitle: i.variantTitle, quantity: i.quantity, lineTotalCents: i.unitPriceCents * i.quantity })),
    subtotalCents: record.subtotalCents,
    shippingCents: record.shippingCents,
    totalCents: record.subtotalCents + record.shippingCents,
  };
  return c.json(view);
});

// "Pay" on the fake page. It builds the same checkout.session.completed event Stripe would send and
// runs it through the real event handler, so the order path is the one production uses.
checkoutApi.post("/checkout/fake/:id/complete", async (c) => {
  if (!fakeOnly(c.env)) return c.json({ error: "not_found" }, 404);
  const record = await fakeRecord(c.env, c.req.param("id"));
  if (!record) return c.json({ error: "not_found" }, 404);
  if (record.status === "expired") return c.json({ error: "session_expired" }, 410);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid_request" }, 400);
  }
  const details = fakeCompleteSchema.safeParse(body);
  if (!details.success) return c.json({ error: "invalid_request" }, 400);
  const d = details.data;
  const sessionId = record.stripeSessionId ?? `fake_cs_${record.id}`;

  const outcome = await processStripeEvent(c.env, {
    id: `evt_fake_${record.id}`,
    type: "checkout.session.completed",
    data: {
      object: {
        id: sessionId,
        payment_status: "paid",
        currency: record.currency.toLowerCase(),
        amount_subtotal: record.subtotalCents,
        amount_total: record.subtotalCents + record.shippingCents,
        payment_intent: `pi_fake_${record.id}`,
        total_details: { amount_discount: 0, amount_shipping: record.shippingCents },
        metadata: { checkout_id: record.id, brand: record.brandSlug },
        customer_details: { email: d.email, name: d.name },
        shipping_details: { name: d.name, address: { line1: d.line1, city: d.city, state: d.state, postal_code: d.postalCode, country: "US" } },
      },
    },
  });
  if (outcome.status !== 200) return c.json({ error: "order_failed" }, 500);
  const url = new URL(c.req.url);
  const q = overrideAllowed(c.env.APP_ENV) && url.searchParams.get("brand") ? `&brand=${encodeURIComponent(url.searchParams.get("brand")!)}` : "";
  return c.json({ url: `/checkout/success?session_id=${encodeURIComponent(sessionId)}${q}` });
});
