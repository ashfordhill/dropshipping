import { introspectWorkflowInstance } from "cloudflare:test";
import demoBrandJson from "../../../fixtures/brands/demo/brand.json?raw";
import { parseBrandConfig } from "../../shared/brand/schema.ts";
import type { Scenario } from "../../shared/orders/scenario.ts";
import { planWaits, type WaitPlan } from "./plan";
import { cancelByCustomer } from "../orders/actions";
import { listEvents, type StoredEvent } from "../orders/events";
import { loadOrder } from "../orders/lifecycle";

// OF-08: runs one scenario through the real OrderWorkflow, offline. Vendors are mock adapters, sleeps are
// off and the clock is the order's own, so weeks of waiting take a moment. The result is the order's
// event log, which is what the readable timeline is made from.

export const SIM_ORDERED_AT = "2026-01-05T10:00:00.000Z";

export interface FulfillmentView {
  sku: string;
  vendor: string;
  status: string;
  carrier: string | null;
  trackingNumber: string | null;
}
export interface TaskView {
  kind: string;
  title: string;
  status: string;
}
export interface ScenarioRun {
  scenario: Scenario;
  orderNumber: string;
  orderedAt: string;
  finalStatus: string;
  events: StoredEvent[];
  fulfillments: FulfillmentView[];
  tasks: TaskView[];
  emails: { subject: string }[];
  plan: WaitPlan;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function until<T>(what: string, probe: () => Promise<T | null | false>, limitMs = 15_000): Promise<T> {
  const stop = Date.now() + limitMs;
  for (;;) {
    const found = await probe();
    if (found) return found;
    if (Date.now() > stop) throw new Error(`Timed out waiting for ${what}`);
    await sleep(25);
  }
}

/** Puts the demo brand, a demo product with two variants, and the scenario's vendors and offers in place. */
export async function seedScenario(env: Env, scenario: Scenario, index: number) {
  const db = env.DB;
  const parsed = parseBrandConfig(JSON.parse(demoBrandJson));
  if (!parsed.ok) throw new Error("demo brand fixture is invalid");
  const brand = { ...parsed.brand, slug: "sim", hostnames: ["sim.example.test"] };
  const stamp = "2026-01-01T00:00:00.000Z";
  const id = `sim-${scenario.name}-${index}`;
  const run = (sql: string, ...binds: unknown[]) => db.prepare(sql).bind(...binds).run();

  await run("INSERT OR REPLACE INTO brands (slug, hostnames, config, updated_at) VALUES ('sim', ?1, ?2, ?3)", JSON.stringify(brand.hostnames), JSON.stringify(brand), stamp);
  await run("INSERT OR IGNORE INTO shipping_profiles (id, name, handling_days_min, handling_days_max, transit_days_min, transit_days_max) VALUES ('tracked', 'Tracked, duties paid', 2, 4, 7, 15)");
  await run(
    `INSERT OR IGNORE INTO products (id, slug, title, description, status, shipping_profile_id, variant_label, created_at, updated_at)
     VALUES ('sim-product', 'sim-product', 'Orbit spinner', 'Made-up demo product', 'live', 'tracked', 'Finish', ?1, ?1)`,
    stamp,
  );
  const variants = [
    ["SIM-A", "Silver", 1499],
    ["SIM-B", "Blue", 999],
  ] as const;
  for (const [sku, title, price] of variants) {
    await run("INSERT OR IGNORE INTO variants (id, product_id, sku, title, price_cents, currency, position) VALUES (?1, 'sim-product', ?1, ?2, ?3, 'USD', 0)", sku, title, price);
  }

  // Only this scenario's vendors may take the demo variants.
  await run("DELETE FROM vendor_offers");
  await run("DELETE FROM vendors");
  const roles = [["primary", 0, scenario.vendors.primary], ["fallback", 1, scenario.vendors.fallback]] as const;
  for (const [role, priority, script] of roles) {
    if (!script) continue;
    const vendorId = `sim-${role}`;
    await run("INSERT OR REPLACE INTO vendors (id, name, notes, active, created_at) VALUES (?1, ?2, '', 1, ?3)", vendorId, `Demo Vendor (${role})`, stamp);
    for (const [sku] of variants) {
      await run(
        `INSERT OR REPLACE INTO vendor_offers (id, vendor_id, variant_id, priority, adapter, adapter_config, vendor_sku, cost_cents, currency, active)
         VALUES (?1, ?2, ?3, ?4, 'mock', ?5, ?3, 600, 'USD', 1)`,
        `${vendorId}-${sku}`,
        vendorId,
        sku,
        priority,
        JSON.stringify({ scenario: scenario.name, role, script }),
      );
    }
  }

  const lines = scenario.lines.map((l) => ({ ...l, price: variants.find(([sku]) => sku === l.sku)![2], title: variants.find(([sku]) => sku === l.sku)![1] }));
  const subtotal = lines.reduce((n, l) => n + l.price * l.quantity, 0);
  const number = `SIM-${1001 + index}`;
  await run("INSERT OR REPLACE INTO checkout_sessions (id, stripe_session_id, brand_slug, origin, status, currency, subtotal_cents, shipping_cents, items, created_at, expires_at) VALUES (?1, ?1, 'sim', 'https://sim.example.test', 'complete', 'USD', ?2, 0, '[]', ?3, ?3)", id, subtotal, SIM_ORDERED_AT);
  await run(
    `INSERT INTO orders (id, number, brand_slug, stripe_session_id, checkout_id, status, email, customer_name, shipping_address, currency, subtotal_cents, shipping_cents, discount_cents, total_cents, payment_intent_id, created_at)
     VALUES (?1, ?2, 'sim', ?1, ?1, 'paid', 'sam@example.test', 'Sam Shopper', ?3, 'USD', ?4, 0, 0, ?4, ?5, ?6)`,
    id,
    number,
    JSON.stringify({ name: "Sam Shopper", line1: "1 Demo Way", city: "Springfield", state: "IL", postalCode: "62701", country: "US" }),
    subtotal,
    `pi_fake_${id}`,
    SIM_ORDERED_AT,
  );
  for (const l of lines) {
    await run(
      "INSERT INTO order_items (id, order_id, variant_id, sku, product_slug, title, variant_title, quantity, unit_price_cents, currency) VALUES (?1, ?2, ?3, ?3, 'sim-product', 'Orbit spinner', ?4, ?5, ?6, 'USD')",
      `${id}-${l.sku}`,
      id,
      l.sku,
      l.title,
      l.quantity,
      l.price,
    );
  }
  return { orderId: id, number };
}

export async function runScenario(env: Env, scenario: Scenario, index: number): Promise<ScenarioRun> {
  const { orderId, number } = await seedScenario(env, scenario, index);
  const plan = planWaits(scenario, SIM_ORDERED_AT);

  await using instance = await introspectWorkflowInstance(env.ORDER_WORKFLOW, orderId);
  await instance.modify(async (m) => {
    await m.disableSleeps();
    for (const t of plan.timeouts) await m.forceEventTimeout({ name: t.step });
    for (const e of plan.events) await m.mockEvent({ type: e.type, payload: e.payload });
  });
  await env.ORDER_WORKFLOW.create({ id: orderId, params: { orderId, brandSlug: "sim" } });

  if (plan.customerCancelAt) {
    // The customer follows the cancel link in the delay notice, as they would from their inbox.
    const email = await until("the delay notice", async () => (await env.DB.prepare("SELECT body_text AS text FROM email_outbox WHERE to_address = 'sam@example.test' AND subject LIKE 'Delay on%' AND brand_slug = 'sim' ORDER BY created_at DESC").first<{ text: string }>()) ?? null);
    const link = /orders\/cancel\?order=([^&\s\]]+)&token=([^\s\]]+)/.exec(email.text);
    if (!link) throw new Error("the delay notice has no cancel link");
    const order = (await loadOrder(env.DB, orderId))!;
    const result = await cancelByCustomer(env, order, link[2]!, plan.customerCancelAt);
    if (result !== "done") throw new Error(`cancel link answered ${result}`);
  } else {
    await instance.waitForStatus("complete");
  }

  const order = (await loadOrder(env.DB, orderId))!;
  const fulfillments = (
    await env.DB
      .prepare("SELECT i.sku AS sku, v.name AS vendor, f.status AS status, f.carrier AS carrier, f.tracking_number AS trackingNumber FROM fulfillments f JOIN order_items i ON i.id = f.order_item_id JOIN vendor_offers o ON o.id = f.vendor_offer_id JOIN vendors v ON v.id = o.vendor_id WHERE f.order_id = ?1 ORDER BY i.sku")
      .bind(orderId)
      .all<FulfillmentView>()
  ).results;
  const tasks = (await env.DB.prepare("SELECT kind, title, status FROM operator_tasks WHERE order_id = ?1 ORDER BY created_at, id").bind(orderId).all<TaskView>()).results;
  const events = await listEvents(env.DB, orderId);
  const emails = events.filter((e) => e.type === "email_sent").map((e) => ({ subject: String(e.detail.subject) }));
  return { scenario, orderNumber: number, orderedAt: SIM_ORDERED_AT, finalStatus: order.status, events, fulfillments, tasks, emails, plan };
}
