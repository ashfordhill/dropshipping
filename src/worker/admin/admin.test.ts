import { env } from "cloudflare:workers";
import { introspectWorkflowInstance } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import demoBrandJson from "../../../fixtures/brands/demo/brand.json?raw";
import altBrandJson from "../../../fixtures/brands/demo-alt/brand.json?raw";
import { parseScenario } from "../../shared/orders/scenario.ts";
import { renderAssistedMessage } from "../../shared/orders/assisted-message.ts";
import { clearBrandCache } from "../brand/resolve";
import { getProduct } from "../catalog/repository";
import { AssistedAdapter } from "../fulfillment/adapters/assisted";
import { SCENARIOS } from "../fulfillment/scenarios";
import app from "../index";
import { notifyOperator } from "../notify/operator";
import { currentStatus, listEvents } from "../orders/events";
import { loadOrder } from "../orders/lifecycle";
import { seedScenario, until } from "../simulator/run";
import { applyMigrations } from "../test/migrate";

const SHELL = `<!doctype html><html lang="en"><head><title>Storefront</title></head><body></body></html>`;
const assets = { fetch: async () => new Response(SHELL, { headers: { "content-type": "text/html" } }) } as unknown as Fetcher;
// The development bypass stands in for Cloudflare Access; access.test.ts covers the token itself.
const call = (path: string, init: RequestInit = {}, over: Record<string, unknown> = {}) =>
  app.fetch(new Request(`http://sim.example.test${path}`, init), { ...env, ASSETS: assets, APP_ENV: "development", ...over } as unknown as Env);
const send = (method: string, path: string, body?: unknown) => call(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const json = async (response: Response) => (await response.json()) as any;

beforeAll(applyMigrations);
beforeEach(() => clearBrandCache());

let counter = 500;

/** A made-up order whose vendor offers use the assisted adapter, with the workflow started. */
async function assistedOrder(channel = "wechat") {
  const index = counter++;
  const { orderId, number } = await seedScenario(env, SCENARIOS[0]!, index);
  await env.DB.prepare("UPDATE vendor_offers SET adapter = 'assisted', adapter_config = ?1").bind(JSON.stringify({ channel })).run();
  const instance = await introspectWorkflowInstance(env.ORDER_WORKFLOW, orderId);
  await instance.modify(async (m) => {
    await m.disableSleeps();
  });
  await env.ORDER_WORKFLOW.create({ id: orderId, params: { orderId, brandSlug: "sim" } });
  const task = await until("the place task", async () => (await env.DB.prepare("SELECT id FROM operator_tasks WHERE order_id = ?1 AND kind = 'place_vendor_order'").bind(orderId).first<{ id: string }>()) ?? null);
  return { orderId, number, taskId: task.id, instance };
}

/** Ends an order's workflow, so a test leaves nothing running behind it. */
async function stop(orderId: string, instance: AsyncDisposable) {
  void orderId;
  await instance[Symbol.asyncDispose]();
}

const placed = { vendorOrderRef: "WC-48213", costCents: 640, paymentMethod: "wechat_pay" };

describe("assisted message templates (OF-03, OF-04)", () => {
  const facts = { orderNumber: "SUN-1001", vendorName: "Demo Vendor A", sku: "ORB-1", vendorSku: "V-ORB-1", title: "Orbit spinner", variantTitle: "Silver", quantity: 2, shipTo: { name: "Sam Shopper", line1: "1 Demo Way", line2: "Apt 4", city: "Springfield", state: "IL", postalCode: "62701", country: "US" } };

  for (const channel of ["wechat", "whatsapp", "email", "web"] as const) {
    it(`${channel}: Chinese and English, with the item, quantity and address`, () => {
      const message = renderAssistedMessage(channel, facts);
      expect(message.zh).toMatch(/[一-鿿]/);
      expect(message.en).not.toMatch(/[一-鿿]/);
      for (const text of [message.zh, message.en]) {
        expect(text).toContain("V-ORB-1");
        expect(text).toContain("SUN-1001");
        expect(text).toContain("62701");
        expect(text).toContain("Apt 4");
      }
      expect(message.en).toContain("quantity 2");
      expect(message.zh).toContain("数量 2");
      // Neutral packaging and duties paid are asked for in every channel, in both languages.
      expect(message.en).toMatch(/neutrally/);
      expect(message.en).toMatch(/DDP/);
      expect(message.zh).toMatch(/中性包装/);
      expect(message.zh).toMatch(/DDP/);
    });
  }

  it("gives email and web a subject, and chat channels none", () => {
    expect(renderAssistedMessage("email", facts).subject).toEqual({ zh: "订单 SUN-1001", en: "Order SUN-1001" });
    expect(renderAssistedMessage("web", facts).subject?.en).toBe("Website order SUN-1001");
    expect(renderAssistedMessage("wechat", facts).subject).toBeUndefined();
  });

  it("the adapter needs a known channel and never calls out", async () => {
    expect(() => AssistedAdapter.fromConfig({})).toThrow(/channel/);
    expect(() => AssistedAdapter.fromConfig({ channel: "fax" })).toThrow(/channel/);
    const outside = vi.fn();
    vi.stubGlobal("fetch", outside);
    const result = await AssistedAdapter.fromConfig({ channel: "email" }).placeOrder({
      idempotencyKey: "k",
      orderNumber: "SUN-1001",
      attempt: 1,
      item: { sku: "ORB-1", vendorSku: "V-1", title: "Orbit spinner", variantTitle: "Silver", quantity: 1 },
      shipTo: facts.shipTo,
      offer: { id: "o", vendorId: "v", vendorName: "Demo Vendor A", costCents: 600, currency: "USD", config: {} },
    });
    vi.unstubAllGlobals();
    expect(outside).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: "needs_operator", task: { kind: "place_vendor_order" } });
  });
});

describe("assisted vendors through the real workflow (OF-04, OF-05, AD-02)", () => {
  it("creates a task with the bilingual message; the operator confirms it and enters tracking; the customer sees tracking", async () => {
    const { orderId, number, taskId, instance } = await assistedOrder("wechat");
    onTestFinished(() => stop(orderId, instance));

    // The order is waiting on a person, not a vendor, and has a line with no reference yet.
    expect(await currentStatus(env.DB, orderId)).toBe("awaitingVendor");
    const task = (await json(await call(`/api/admin/tasks/${taskId}`))).data;
    expect(task).toMatchObject({ kind: "place_vendor_order", status: "open", orderNumber: number });
    expect(task.detail.channel).toBe("wechat");
    expect(task.detail.message.zh).toMatch(/中性包装/);
    expect(task.detail.message.en).toContain(number);
    expect((await env.DB.prepare("SELECT vendor_order_ref AS ref FROM fulfillments WHERE order_id = ?1").bind(orderId).first<{ ref: string }>())!.ref).toBe("pending");

    // Nothing in the form: refused, and the task stays open.
    const refused = await send("POST", `/api/admin/tasks/${taskId}/complete`, {});
    expect(refused.status).toBe(400);
    expect((await json(refused)).issues.map((i: any) => i.path)).toEqual(expect.arrayContaining(["vendorOrderRef", "paymentMethod"]));
    expect((await send("POST", `/api/admin/tasks/${taskId}/complete`, { ...placed, paymentMethod: "cash" })).status).toBe(400);

    // The operator places the order and records the reference, the cost and how they paid (OF-05).
    expect((await send("POST", `/api/admin/tasks/${taskId}/complete`, { ...placed, note: "paid in app" })).status).toBe(200);
    const fulfillment = (await env.DB.prepare("SELECT vendor_order_ref AS ref, cost_cents AS cost, payment_method AS method FROM fulfillments WHERE order_id = ?1").bind(orderId).first<any>())!;
    expect(fulfillment).toEqual({ ref: "WC-48213", cost: 640, method: "wechat_pay" });
    expect((await send("POST", `/api/admin/tasks/${taskId}/complete`, placed)).status).toBe(409);
    await until("the vendor to be confirmed", async () => (await currentStatus(env.DB, orderId)) === "vendorConfirmed");

    // The next job is the tracking number.
    const tracking = await until("the tracking task", async () => (await env.DB.prepare("SELECT id FROM operator_tasks WHERE order_id = ?1 AND kind = 'enter_tracking' AND status = 'open'").bind(orderId).first<{ id: string }>()) ?? null);
    expect((await send("POST", `/api/admin/tasks/${tracking.id}/complete`, { carrier: "Demo Post" })).status).toBe(400);
    expect((await send("POST", `/api/admin/tasks/${tracking.id}/complete`, { carrier: "Demo Post", trackingNumber: "DP-ASSISTED-1" })).status).toBe(200);
    await until("the order to ship", async () => (await currentStatus(env.DB, orderId)) === "shipped");

    // The customer sees tracking, and nothing about the vendor.
    const lookup = await call("/api/orders/lookup", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "10.9.9.9" }, body: JSON.stringify({ orderNumber: number, email: "sam@example.test" }) });
    const body = await json(lookup);
    expect(body.status).toBe("shipped");
    expect(JSON.stringify(body)).toContain("DP-ASSISTED-1");
    expect(JSON.stringify(body)).not.toMatch(/WC-48213|wechat|640/i);

    // The record says who did what.
    const events = await listEvents(env.DB, orderId);
    const recorded = events.find((e) => e.type === "vendor_order_recorded")!;
    expect(recorded).toMatchObject({ actorKind: "operator", actorId: "dev@localhost" });
    expect(recorded.detail).toMatchObject({ vendorOrderRef: "WC-48213", costCents: 640, paymentMethod: "wechat_pay" });
    expect(events.filter((e) => e.type === "operator_task_done")).toHaveLength(2);
    const view = (await json(await call(`/api/admin/orders/${orderId}`))).data;
    expect(view.fulfillments[0]).toMatchObject({ vendor: "Demo Vendor (primary)", vendorOrderRef: "WC-48213", costCents: 640, paymentMethod: "wechat_pay", trackingNumber: "DP-ASSISTED-1", adapter: "assisted" });
    expect(view.events.map((e: any) => e.text).join("\n")).toContain("Operator placed SIM-A with the vendor");

    // The vendor delivers, and the order completes.
    await (await env.ORDER_WORKFLOW.get(orderId)).sendEvent({ type: "delivered", payload: {} });
    await instance.waitForStatus("complete");
    expect(await currentStatus(env.DB, orderId)).toBe("delivered");
  }, 45_000);

  it("lists open tasks and filters them", async () => {
    const { orderId, number, instance } = await assistedOrder("email");
    onTestFinished(() => stop(orderId, instance));
    const list = await json(await call(`/api/admin/tasks?filter=${encodeURIComponent(JSON.stringify({ status: "open", q: number }))}`));
    expect(list.total).toBe(1);
    expect(list.data[0]).toMatchObject({ kind: "place_vendor_order", orderNumber: number, status: "open" });
    expect(list.data[0].detail).toBeUndefined();
    expect((await json(await call(`/api/admin/tasks?filter=${encodeURIComponent(JSON.stringify({ status: "done", q: number }))}`))).total).toBe(0);
  }, 30_000);

  it("an operator who cannot place the order can refund it from the task", async () => {
    const index = counter++;
    const scenario = parseScenario(`name: stuck\ntitle: t\nsummary: s\nlines:\n  - { sku: SIM-A, quantity: 1 }\nvendors:\n  primary:\n    place:\n      - { status: rejected, reason: out_of_stock }\n`);
    const { orderId } = await seedScenario(env, scenario, index);
    await using instance = await introspectWorkflowInstance(env.ORDER_WORKFLOW, orderId);
    await instance.modify(async (m) => {
      await m.disableSleeps();
    });
    await env.ORDER_WORKFLOW.create({ id: orderId, params: { orderId, brandSlug: "sim" } });
    const task = await until("the placement task", async () => (await env.DB.prepare("SELECT id FROM operator_tasks WHERE order_id = ?1 AND kind LIKE 'placement_%'").bind(orderId).first<{ id: string }>()) ?? null);
    await until("the order to need attention", async () => (await currentStatus(env.DB, orderId)) === "needsAttention");

    expect((await send("POST", `/api/admin/tasks/${task.id}/complete`, { action: "wrong" })).status).toBe(400);
    expect((await send("POST", `/api/admin/tasks/${task.id}/complete`, { action: "refund", note: "sold out for good" })).status).toBe(200);
    await until("the refund", async () => (await currentStatus(env.DB, orderId)) === "refunded");
    const refund = (await listEvents(env.DB, orderId)).find((e) => e.type === "refund_issued")!;
    expect(refund.detail).toMatchObject({ reason: "could-not-fulfil" });
    expect((await env.DB.prepare("SELECT status, resolved_by AS by FROM operator_tasks WHERE id = ?1").bind(task.id).first<any>())).toEqual({ status: "done", by: "dev@localhost" });
  }, 45_000);

  it("refuses retry or refund for an order that is not waiting for an operator, but lets the task be dismissed", async () => {
    const { orderId } = await seedScenario(env, SCENARIOS[0]!, counter++);
    await env.DB.prepare("INSERT INTO operator_tasks (id, order_id, kind, title, detail, status, created_at) VALUES ('t-dismiss', ?1, 'delivery_unconfirmed', 'No delivery news', '{}', 'open', '2026-01-01T00:00:00.000Z')").bind(orderId).run();
    const refused = await send("POST", "/api/admin/tasks/t-dismiss/complete", { action: "retry" });
    expect(refused.status).toBe(409);
    expect((await json(refused)).error).toBe("not_waiting");
    expect((await send("POST", "/api/admin/tasks/t-dismiss/complete", { action: "dismiss", note: "customer confirmed by email" })).status).toBe(200);
    expect((await send("POST", "/api/admin/tasks/t-dismiss/complete", { action: "dismiss" })).status).toBe(409);
    expect((await send("POST", "/api/admin/tasks/no-such-task/complete", { action: "dismiss" })).status).toBe(404);
  });
});

describe("operator notifications (AD-02, AQ-03)", () => {
  const HOOK = "http://hooks.stand-in.test:12114/operator";
  let calls: { url: string; body: any }[] = [];
  beforeEach(() => {
    calls = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url !== HOOK) throw new Error(`unexpected outside request: ${url}`);
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response("ok");
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("emails the operator and calls the configured webhook, with no customer details", async () => {
    const { orderId, number } = await seedScenario(env, SCENARIOS[0]!, counter++);
    const order = (await loadOrder(env.DB, orderId))!;
    const over = { ...env, OPERATOR_EMAIL: "operator@example.test", OPERATOR_WEBHOOK_URL: HOOK, APP_ENV: "test" } as unknown as Env;
    await notifyOperator(over, order, { id: "task_x", kind: "place_vendor_order", title: "Place 1 × Orbit spinner" });
    const mail = (await env.DB.prepare("SELECT subject, body_text AS text FROM email_outbox WHERE to_address = 'operator@example.test' ORDER BY created_at DESC").first<any>())!;
    expect(mail.subject).toBe(`[Task] ${number}: Place 1 × Orbit spinner`);
    expect(mail.text).toContain("https://sim.example.test/admin/#/tasks/task_x/show");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toMatchObject({ order: number, task: { id: "task_x", kind: "place_vendor_order" }, url: "https://sim.example.test/admin/#/tasks/task_x/show" });
    expect(JSON.stringify([mail, calls])).not.toMatch(/sam@example|Springfield|Shopper/);
  });

  it("does nothing when neither an address nor a webhook is set, and reports a failing webhook", async () => {
    const { orderId } = await seedScenario(env, SCENARIOS[0]!, counter++);
    const order = (await loadOrder(env.DB, orderId))!;
    await notifyOperator({ ...env, OPERATOR_EMAIL: undefined, OPERATOR_WEBHOOK_URL: undefined } as unknown as Env, order, { id: "t", kind: "k", title: "T" });
    expect(calls).toHaveLength(0);
    vi.stubGlobal("fetch", async () => new Response("no", { status: 500 }));
    await expect(notifyOperator({ ...env, OPERATOR_WEBHOOK_URL: HOOK } as unknown as Env, order, { id: "t", kind: "k", title: "T" })).rejects.toThrow(/webhook answered 500/);
  });
});

describe("orders and refunds (AD-02)", () => {
  it("lists and filters orders, and shows a timeline", async () => {
    const { orderId, number } = await seedScenario(env, SCENARIOS[0]!, counter++);
    const list = await json(await call(`/api/admin/orders?filter=${encodeURIComponent(JSON.stringify({ q: number.toLowerCase() }))}`));
    expect(list.total).toBe(1);
    expect(list.data[0]).toMatchObject({ id: orderId, number, status: "paid", brand: "sim" });
    expect((await json(await call(`/api/admin/orders?filter=${encodeURIComponent(JSON.stringify({ status: "refunded", q: number }))}`))).total).toBe(0);
    const one = (await json(await call(`/api/admin/orders/${orderId}`))).data;
    expect(one).toMatchObject({ number, email: "sam@example.test", canRefund: false });
    expect(one.actionTokenHash).toBeUndefined();
    expect((await call("/api/admin/orders/nope")).status).toBe(404);
  });

  it("refunds a delayed order through Stripe at the configured base URL, once", async () => {
    const BASE = "http://stripe.stand-in.test:12111";
    const calls: { url: string; key: string | null }[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith(BASE)) throw new Error(`unexpected outside request: ${url}`);
      calls.push({ url, key: new Headers(init?.headers).get("idempotency-key") });
      return new Response(JSON.stringify({ id: "re_admin_1", object: "refund", status: "succeeded" }), { headers: { "content-type": "application/json" } });
    });
    const { orderId } = await seedScenario(env, SCENARIOS[0]!, counter++);
    await env.DB.prepare("UPDATE orders SET status = 'late' WHERE id = ?1").bind(orderId).run();
    await env.DB.prepare("INSERT INTO operator_tasks (id, order_id, kind, title, detail, status, created_at) VALUES ('t-refund', ?1, 'vendor_silent', 'x', '{}', 'open', '2026-01-01T00:00:00.000Z')").bind(orderId).run();
    const over = { PAYMENTS_MODE: "stripe", STRIPE_SECRET_KEY: "sk_test_placeholder", STRIPE_API_BASE: BASE };

    expect((await json(await call(`/api/admin/orders/${orderId}`))).data.canRefund).toBe(true);
    const response = await call(`/api/admin/orders/${orderId}/refund`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ note: "customer asked" }) }, over);
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ key: `refund-${orderId}` });
    expect(await currentStatus(env.DB, orderId)).toBe("refunded");
    const events = await listEvents(env.DB, orderId);
    expect(events.find((e) => e.type === "refund_issued")).toMatchObject({ actorKind: "operator", actorId: "dev@localhost" });
    expect(events.find((e) => e.type === "refund_issued")!.detail.reference).toBe("re_admin_1");
    expect((await env.DB.prepare("SELECT status FROM operator_tasks WHERE id = 't-refund'").first<any>())!.status).toBe("done");
    // A second press refunds nothing more.
    expect((await call(`/api/admin/orders/${orderId}/refund`, { method: "POST" }, over)).status).toBe(200);
    expect(calls).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it("refuses to refund an order that has shipped, and says why", async () => {
    const { orderId } = await seedScenario(env, SCENARIOS[0]!, counter++);
    await env.DB.prepare("UPDATE orders SET status = 'shipped' WHERE id = ?1").bind(orderId).run();
    const response = await send("POST", `/api/admin/orders/${orderId}/refund`, {});
    expect(response.status).toBe(409);
    expect((await json(response)).message).toMatch(/shipped/);
    expect(await currentStatus(env.DB, orderId)).toBe("shipped");
    expect((await send("POST", "/api/admin/orders/nope/refund", {})).status).toBe(404);
  });
});

describe("products and the publish gate (CT-01, CT-03, AD-02)", () => {
  const draft = {
    slug: "admin-lamp",
    title: "Admin lamp",
    description: "A made-up lamp for the admin tests.",
    status: "draft",
    shippingProfileId: "tracked",
    variantLabel: "Finish",
    variants: [{ sku: "ADM-1", title: "Warm", priceCents: 2499, currency: "USD" }],
    brands: ["sim"],
    collections: [],
  };
  const compliance = { ageGradeMin: 14, batteries: "none", magnets: false, smallParts: false, containsPlantMaterial: false, cpscRegulated: false, hsCode: "9405.42", countryOfOrigin: "CN" };

  beforeAll(async () => {
    await seedScenario(env, SCENARIOS[0]!, 490);
  });

  it("saves a half-filled draft, blocks going live with the gate's reasons, and publishes once complete", async () => {
    const created = await send("POST", "/api/admin/products", draft);
    expect(created.status).toBe(201);
    expect((await json(created)).data).toMatchObject({ id: "admin-lamp", status: "draft", variants: [{ id: "ADM-1", sku: "ADM-1", priceCents: 2499 }], brands: ["sim"] });
    expect((await send("POST", "/api/admin/products", draft)).status).toBe(409);

    const blocked = await send("PUT", "/api/admin/products/admin-lamp", { ...draft, status: "live" });
    expect(blocked.status).toBe(422);
    const body = await json(blocked);
    expect(body.error).toBe("publish_blocked");
    expect(body.blockers.map((b: any) => b.field)).toEqual(expect.arrayContaining(["ageGradeMin", "batteries", "hsCode", "countryOfOrigin"]));
    expect((await env.DB.prepare("SELECT status FROM products WHERE id = 'admin-lamp'").first<any>())!.status).toBe("draft");

    const live = await send("PUT", "/api/admin/products/admin-lamp", { ...draft, ...compliance, status: "live" });
    expect(live.status).toBe(200);
    expect((await getProduct(env.DB, "sim", "admin-lamp"))?.title).toBe("Admin lamp");
  });

  it("never publishes plant material, and wants a CPC for ages 12 and under", async () => {
    const plant = await send("POST", "/api/admin/products", { ...draft, ...compliance, slug: "admin-seeds", variants: [{ sku: "ADM-S1", title: "Pack", priceCents: 500 }], containsPlantMaterial: true, status: "live" });
    expect(plant.status).toBe(422);
    expect((await json(plant)).blockers.map((b: any) => b.code)).toContain("plant_material");

    const kids = { ...draft, ...compliance, slug: "admin-kids", variants: [{ sku: "ADM-K1", title: "One", priceCents: 700 }], ageGradeMin: 8, status: "live" };
    const noCpc = await send("POST", "/api/admin/products", kids);
    expect(noCpc.status).toBe(422);
    expect((await json(noCpc)).blockers.map((b: any) => b.code)).toContain("cpc_required");
    expect((await send("POST", "/api/admin/products", { ...kids, cpcFile: "cpc/admin-kids.pdf" })).status).toBe(201);
  });

  it("checks the pieces the form cannot: variants, profile, brands and collections", async () => {
    const bad = await send("POST", "/api/admin/products", { ...draft, slug: "admin-bad", variants: [{ sku: "A", title: "x", priceCents: 0 }, { sku: "A", title: "y", priceCents: 10.5 }], shippingProfileId: "nope", brands: ["ghost"], collections: ["ghost"] });
    expect(bad.status).toBe(400);
    expect((await env.DB.prepare("SELECT 1 FROM products WHERE id = 'admin-bad'").first())).toBeNull();
    const dup = await send("POST", "/api/admin/products", { ...draft, slug: "admin-dup", variants: [{ sku: "ADM-1", title: "Same SKU", priceCents: 100 }] });
    expect(dup.status).toBe(400);
    expect(JSON.stringify(await json(dup))).toMatch(/SKU ADM-1 is used by another variant/);
    const slugChange = await send("PUT", "/api/admin/products/admin-lamp", { ...draft, slug: "renamed" });
    expect(slugChange.status).toBe(400);
  });

  it("edits variants, and will not drop a variant that has vendor offers", async () => {
    const edited = await send("PUT", "/api/admin/products/admin-lamp", { ...draft, ...compliance, status: "live", variants: [{ id: "ADM-1", sku: "ADM-1", title: "Warm", priceCents: 2599 }, { sku: "ADM-2", title: "Cool", priceCents: 2699 }] });
    expect(edited.status).toBe(200);
    expect((await json(edited)).data.variants.map((v: any) => v.priceCents)).toEqual([2599, 2699]);
    await send("POST", "/api/admin/vendors", { id: "admin-vendor", name: "Admin Vendor" });
    expect((await send("POST", "/api/admin/offers", { id: "admin-offer", vendorId: "admin-vendor", variantId: "ADM-2", priority: 0, adapter: "assisted", adapterConfig: '{"channel":"email"}', costCents: 900 })).status).toBe(201);
    const dropped = await send("PUT", "/api/admin/products/admin-lamp", { ...draft, ...compliance, status: "live", variants: [{ id: "ADM-1", sku: "ADM-1", title: "Warm", priceCents: 2599 }] });
    expect(dropped.status).toBe(400);
    expect(JSON.stringify(await json(dropped))).toMatch(/has vendor offers/);
    expect((await send("DELETE", "/api/admin/products/admin-lamp")).status).toBe(409);
  });

  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const upload = (id: string, file: File | null, alt = "A lamp on a desk") => {
    const form = new FormData();
    if (file) form.set("file", file);
    form.set("alt", alt);
    return call(`/api/admin/products/${id}/images`, { method: "POST", body: form });
  };

  it("uploads an image to R2, serves a draft's image to the admin only, and removes it", async () => {
    expect((await send("POST", "/api/admin/products", { ...draft, slug: "admin-draft", variants: [{ sku: "ADM-D1", title: "One", priceCents: 300 }] })).status).toBe(201);
    const response = await upload("admin-draft", new File([PNG], "Desk Lamp (1).PNG", { type: "image/png" }));
    expect(response.status).toBe(201);
    const image = (await json(response)).data.images[0];
    expect(image).toMatchObject({ file: "desk-lamp-1.png", alt: "A lamp on a desk", url: "/api/admin/media/products/admin-draft/desk-lamp-1.png" });
    expect(await env.MEDIA.head("products/admin-draft/desk-lamp-1.png")).not.toBeNull();
    // A second file with the same name keeps both.
    const second = (await json(await upload("admin-draft", new File([PNG], "desk-lamp-1.png")))).data.images;
    expect(second.map((i: any) => i.file)).toEqual(["desk-lamp-1.png", "desk-lamp-1-2.png"]);
    // The product is not live, so the public route does not serve it; the admin route does.
    expect((await call("/api/media/products/admin-draft/desk-lamp-1.png")).status).toBe(404);
    const viaAdmin = await call(image.url);
    expect(viaAdmin.status).toBe(200);
    expect(viaAdmin.headers.get("content-security-policy")).toContain("sandbox");
    const removed = await send("DELETE", `/api/admin/products/admin-draft/images/${encodeURIComponent(image.id)}`);
    expect(removed.status).toBe(200);
    expect(await env.MEDIA.head("products/admin-draft/desk-lamp-1.png")).toBeNull();
  });

  it("rejects what is not an image, a missing description, an empty file and a huge file", async () => {
    expect((await upload("admin-kids", new File([new TextEncoder().encode("<script>alert(1)</script>")], "x.png", { type: "image/png" }))).status).toBe(400);
    expect((await upload("admin-kids", new File([PNG], "x.png"), "  ")).status).toBe(400);
    expect((await upload("admin-kids", null)).status).toBe(400);
    expect((await upload("admin-kids", new File([], "x.png"))).status).toBe(400);
    const huge = new Uint8Array(2 * 1024 * 1024 + 1);
    huge.set(PNG);
    expect((await upload("admin-kids", new File([huge], "x.png"))).status).toBe(400);
    expect((await upload("nope", new File([PNG], "x.png"))).status).toBe(404);
    // A real SVG is accepted.
    expect((await upload("admin-kids", new File([`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>`], "mark.svg"))).status).toBe(201);
  });

  it("lists, searches and deletes an unused product", async () => {
    const list = await json(await call(`/api/admin/products?filter=${encodeURIComponent(JSON.stringify({ q: "admin" }))}`));
    expect(list.data.map((p: any) => p.slug)).toEqual(expect.arrayContaining(["admin-lamp", "admin-kids"]));
    expect(list.data[0]).toMatchObject({ variants: expect.any(Number) });
    expect((await send("DELETE", "/api/admin/products/admin-kids")).status).toBe(200);
    expect(await env.MEDIA.head("products/admin-kids/mark.svg")).toBeNull();
    expect((await call("/api/admin/products/admin-kids")).status).toBe(404);
  });
});

describe("vendors and offers (AD-02, OF-05)", () => {
  it("manages vendors and offers, and checks an assisted offer's channel", async () => {
    expect((await send("POST", "/api/admin/vendors", { id: "v-two", name: "Vendor Two", notes: "made up" })).status).toBe(201);
    expect((await send("POST", "/api/admin/vendors", { id: "v-two", name: "Again" })).status).toBe(409);
    expect((await send("PUT", "/api/admin/vendors/v-two", { name: "Vendor Two!", notes: "", active: false })).status).toBe(200);
    expect((await json(await call("/api/admin/vendors/v-two"))).data).toMatchObject({ name: "Vendor Two!", active: false });

    const base = { vendorId: "v-two", variantId: "ADM-1", priority: 0, costCents: 500, vendorSku: "V2-1" };
    const noChannel = await send("POST", "/api/admin/offers", { ...base, id: "o-1", adapter: "assisted", adapterConfig: "{}" });
    expect(noChannel.status).toBe(400);
    expect(JSON.stringify(await json(noChannel))).toMatch(/channel/);
    expect((await send("POST", "/api/admin/offers", { ...base, id: "o-1", adapter: "mock", adapterConfig: "not json" })).status).toBe(400);
    expect((await send("POST", "/api/admin/offers", { ...base, id: "o-1", vendorId: "ghost", adapter: "mock" })).status).toBe(400);
    expect((await send("POST", "/api/admin/offers", { ...base, id: "o-1", variantId: "ghost", adapter: "mock" })).status).toBe(400);
    expect((await send("POST", "/api/admin/offers", { ...base, id: "o-1", adapter: "assisted", adapterConfig: '{"channel":"whatsapp"}' })).status).toBe(201);
    expect((await send("PUT", "/api/admin/offers/o-1", { ...base, adapter: "assisted", adapterConfig: '{"channel":"web"}', costCents: 650 })).status).toBe(200);
    const offer = (await json(await call("/api/admin/offers/o-1"))).data;
    expect(offer).toMatchObject({ costCents: 650, adapterConfig: '{"channel":"web"}', active: true });
    expect((await json(await call(`/api/admin/offers?filter=${encodeURIComponent(JSON.stringify({ vendorId: "v-two" }))}`))).total).toBe(1);

    expect((await send("DELETE", "/api/admin/vendors/v-two")).status).toBe(409);
    expect((await send("DELETE", "/api/admin/offers/o-1")).status).toBe(200);
    expect((await send("DELETE", "/api/admin/vendors/v-two")).status).toBe(200);
  });

  it("will not delete an offer that placed an order", async () => {
    const { orderId } = await seedScenario(env, SCENARIOS[0]!, counter++);
    await env.DB.prepare("INSERT INTO fulfillments (id, order_id, order_item_id, vendor_offer_id, status, vendor_order_ref, cost_cents, currency, placed_at) VALUES ('f-x', ?1, 'i', 'sim-primary-SIM-A', 'placed', 'R', 1, 'USD', '2026-01-01T00:00:00.000Z')").bind(orderId).run();
    expect((await send("DELETE", "/api/admin/offers/sim-primary-SIM-A")).status).toBe(409);
  });
});

describe("brands (BT-01, BT-05, AD-02)", () => {
  const demo = JSON.parse(demoBrandJson);
  const alt = JSON.parse(altBrandJson);
  const adminDemo = { ...demo, slug: "admin-demo", hostnames: ["admin-demo.example.test"], orderPrefix: "ADM" };

  it("creates a brand, edits it with validation, and keeps hostnames and prefixes unique", async () => {
    const created = await send("POST", "/api/admin/brands", { config: adminDemo });
    expect(created.status).toBe(201);
    expect((await json(created)).data).toMatchObject({ id: "admin-demo", valid: true, name: demo.name });
    expect((await send("POST", "/api/admin/brands", { config: adminDemo })).status).toBe(409);
    expect((await send("POST", "/api/admin/brands", { config: alt })).status).toBe(201);

    const invalid = await send("PUT", "/api/admin/brands/admin-demo", { config: { ...adminDemo, theme: { ...adminDemo.theme, palette: { ...adminDemo.theme.palette, text: adminDemo.theme.palette.background } } } });
    expect(invalid.status).toBe(400);
    expect(JSON.stringify(await json(invalid))).toMatch(/contrast/);
    expect((await send("PUT", "/api/admin/brands/admin-demo", { config: { ...adminDemo, name: 5 } })).status).toBe(400);
    expect((await send("PUT", "/api/admin/brands/admin-demo", { config: { ...adminDemo, slug: "other" } })).status).toBe(400);
    expect((await send("PUT", "/api/admin/brands/admin-demo", { config: { ...adminDemo, hostnames: alt.hostnames } })).status).toBe(409);
    expect((await send("PUT", "/api/admin/brands/admin-demo", { config: { ...adminDemo, orderPrefix: alt.orderPrefix } })).status).toBe(409);
    expect((await send("PUT", "/api/admin/brands/ghost", { config: { ...adminDemo, slug: "ghost", hostnames: ["ghost.example.test"], orderPrefix: "GHO" } })).status).toBe(404);

    const saved = await send("PUT", "/api/admin/brands/admin-demo", { config: { ...adminDemo, name: "Renamed Demo" } });
    expect(saved.status).toBe(200);
    // The storefront reads the change at once on this host.
    const page = await app.fetch(new Request("http://admin-demo.example.test/api/catalog/products"), { ...env, ASSETS: assets } as unknown as Env);
    expect(page.status).toBe(200);
    expect((await json(await call("/api/admin/brands"))).data.find((b: any) => b.id === "admin-demo")).toMatchObject({ name: "Renamed Demo", valid: true });
  });

  it("shows a stored brand that no longer validates, with its issues, so it can be fixed", async () => {
    await env.DB.prepare("INSERT OR REPLACE INTO brands (slug, hostnames, config, updated_at) VALUES ('admin-broken', '[\"broken.example.test\"]', '{\"slug\":\"admin-broken\",\"name\":\"Broken\"}', '2026-01-01T00:00:00.000Z')").run();
    const one = (await json(await call("/api/admin/brands/admin-broken"))).data;
    expect(one.valid).toBe(false);
    expect(one.issues.length).toBeGreaterThan(0);
    expect(one.config.name).toBe("Broken");
  });

  it("uploads a logo to R2 and serves it to the admin", async () => {
    const form = new FormData();
    form.set("file", new File([`<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>`], "New Logo.svg"));
    const uploaded = await call("/api/admin/brands/admin-demo/assets", { method: "POST", body: form });
    expect(uploaded.status).toBe(201);
    expect((await json(uploaded)).data).toEqual({ file: "new-logo.svg", url: "/api/admin/media/brands/admin-demo/new-logo.svg" });
    expect((await call("/api/admin/media/brands/admin-demo/new-logo.svg")).status).toBe(200);
    const bad = new FormData();
    bad.set("file", new File(["hello"], "x.svg"));
    expect((await call("/api/admin/brands/admin-demo/assets", { method: "POST", body: bad })).status).toBe(400);
    expect((await call("/api/admin/brands/ghost/assets", { method: "POST", body: form })).status).toBe(404);
  });
});
