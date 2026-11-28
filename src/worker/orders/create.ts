import { and, eq, isNull, sql } from "drizzle-orm";
import { createDb } from "../../db/client";
import { brands, checkoutSessions, orderCounters, orderItems, orders } from "../../db/schema";
import { parseBrandConfig, type BrandConfig } from "../../shared/brand/schema.ts";
import { emailSenderFor } from "../notify/email";
import { renderEmail } from "../notify/templates";

// CP-03: one paid session creates exactly one order. `orders.stripe_session_id` is unique, so even two
// racing deliveries cannot make two. Each later step (workflow, confirmation) is recorded on the order
// and skipped when already done, so a retried delivery finishes the work instead of repeating it.

export interface StoredItem {
  variantId: string;
  sku: string;
  productSlug: string;
  title: string;
  variantTitle: string;
  quantity: number;
  unitPriceCents: number;
}

export interface PaidSession {
  stripeSessionId: string;
  email: string;
  name: string;
  address: { name: string; line1: string; line2?: string; city: string; state: string; postalCode: string; country: string };
  discountCents: number;
  totalCents: number;
  /** The Stripe payment, so a refund can name it. */
  paymentIntentId?: string | undefined;
}

export async function loadBrand(database: D1Database, slug: string): Promise<BrandConfig | null> {
  const row = (await createDb(database).select({ config: brands.config }).from(brands).where(eq(brands.slug, slug)).limit(1))[0];
  if (!row) return null;
  try {
    const parsed = parseBrandConfig(JSON.parse(row.config));
    return parsed.ok ? parsed.brand : null;
  } catch {
    return null;
  }
}

async function nextOrderNumber(database: D1Database, brand: BrandConfig): Promise<string> {
  const rows = await createDb(database)
    .insert(orderCounters)
    .values({ brandSlug: brand.slug, lastNumber: 1001 })
    .onConflictDoUpdate({ target: orderCounters.brandSlug, set: { lastNumber: sql`${orderCounters.lastNumber} + 1` } })
    .returning({ n: orderCounters.lastNumber });
  return `${brand.orderPrefix}-${rows[0]!.n}`;
}

export async function findOrderBySession(database: D1Database, stripeSessionId: string) {
  return (await createDb(database).select().from(orders).where(eq(orders.stripeSessionId, stripeSessionId)).limit(1))[0] ?? null;
}

export async function reloadOrder(database: D1Database, id: string) {
  return (await createDb(database).select().from(orders).where(eq(orders.id, id)).limit(1))[0] ?? null;
}

/** Creates the order for a paid checkout, or returns the one that already exists. */
export async function createOrder(
  database: D1Database,
  brand: BrandConfig,
  checkout: typeof checkoutSessions.$inferSelect,
  paid: PaidSession,
): Promise<{ order: typeof orders.$inferSelect; created: boolean }> {
  const existing = await findOrderBySession(database, paid.stripeSessionId);
  if (existing) return { order: existing, created: false };

  const db = createDb(database);
  const items = JSON.parse(checkout.items) as StoredItem[];
  const id = crypto.randomUUID();
  const number = await nextOrderNumber(database, brand);
  const now = new Date().toISOString();
  try {
    await db.batch([
      db.insert(orders).values({
        id,
        number,
        brandSlug: brand.slug,
        stripeSessionId: paid.stripeSessionId,
        checkoutId: checkout.id,
        email: paid.email.trim().toLowerCase(),
        customerName: paid.name,
        shippingAddress: JSON.stringify(paid.address),
        currency: checkout.currency,
        subtotalCents: checkout.subtotalCents,
        shippingCents: checkout.shippingCents,
        discountCents: paid.discountCents,
        totalCents: paid.totalCents,
        paymentIntentId: paid.paymentIntentId ?? null,
        createdAt: now,
      }),
      ...items.map((item) =>
        db.insert(orderItems).values({
          id: crypto.randomUUID(),
          orderId: id,
          variantId: item.variantId,
          sku: item.sku,
          productSlug: item.productSlug,
          title: item.title,
          variantTitle: item.variantTitle,
          quantity: item.quantity,
          unitPriceCents: item.unitPriceCents,
          currency: checkout.currency,
        }),
      ),
      db.update(checkoutSessions).set({ status: "complete", stripeSessionId: paid.stripeSessionId }).where(eq(checkoutSessions.id, checkout.id)),
    ]);
  } catch (error) {
    // A racing delivery inserted the order first (unique session id): use theirs.
    const winner = await findOrderBySession(database, paid.stripeSessionId);
    if (winner) return { order: winner, created: false };
    throw error;
  }
  const order = (await findOrderBySession(database, paid.stripeSessionId))!;
  return { order, created: true };
}

/** Marks a step as taken by this delivery. Only one of several racing deliveries wins the claim. */
async function claim(database: D1Database, id: string, column: "workflowStartedAt" | "confirmationSentAt"): Promise<boolean> {
  const rows = await createDb(database)
    .update(orders)
    .set({ [column]: new Date().toISOString() })
    .where(and(eq(orders.id, id), isNull(orders[column])))
    .returning({ id: orders.id });
  return rows.length > 0;
}

async function release(database: D1Database, id: string, column: "workflowStartedAt" | "confirmationSentAt"): Promise<void> {
  await createDb(database).update(orders).set({ [column]: null }).where(eq(orders.id, id));
}

/** Starts the fulfillment workflow once per order. The instance id is the order id, so Workflows also refuses duplicates. */
export async function ensureWorkflow(env: Env, order: typeof orders.$inferSelect): Promise<void> {
  if (order.workflowStartedAt || !(await claim(env.DB, order.id, "workflowStartedAt"))) return;
  try {
    await env.ORDER_WORKFLOW.create({ id: order.id, params: { orderId: order.id, brandSlug: order.brandSlug } });
  } catch (error) {
    // An instance with this id already exists: an earlier attempt started it but did not record that.
    if (/already.*exist|exists/i.test(String(error))) return;
    await release(env.DB, order.id, "workflowStartedAt");
    throw error;
  }
}

/** Sends the confirmation once. A failure is logged and never fails the webhook: the customer has paid and the order exists. */
export async function ensureConfirmation(env: Env, brand: BrandConfig, order: typeof orders.$inferSelect, origin: string): Promise<void> {
  if (order.confirmationSentAt || !(await claim(env.DB, order.id, "confirmationSentAt"))) return;
  const db = createDb(env.DB);
  try {
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    await emailSenderFor(env).send(await renderEmail(brand, { ...order, items }, { kind: "confirmation", lookupUrl: `${origin}/orders/lookup` }));
  } catch (error) {
    console.error("order confirmation email failed", { order: order.number, error: String(error) });
    await release(env.DB, order.id, "confirmationSentAt");
  }
}
