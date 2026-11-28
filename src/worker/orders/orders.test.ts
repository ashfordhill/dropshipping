import { env } from "cloudflare:workers";
import { introspectWorkflowInstance } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parseScenario } from "../../shared/orders/scenario.ts";
import { clearBrandCache } from "../brand/resolve";
import { SCENARIOS } from "../fulfillment/scenarios";
import { defaultRegistry, UnknownAdapterError } from "../fulfillment/adapters/registry";
import { AssistedAdapter } from "../fulfillment/adapters/assisted";
import { MockAdapter } from "../fulfillment/adapters/mock";
import { routeOrder } from "../fulfillment/router";
import app from "../index";
import { runScenario, seedScenario, SIM_ORDERED_AT, until } from "../simulator/run";
import { applyMigrations } from "../test/migrate";
import { baseRequest, conformance } from "../test/conformance";
import { cancelByCustomer, keepWaiting } from "./actions";
import { currentStatus, listEvents, recordEvent } from "./events";
import { loadOrder, refundOrder, sendOrderEmail, sha256Hex } from "./lifecycle";
import { InvalidTransitionError } from "../../shared/orders/state-machine.ts";
import { renderEmail, type EmailContent } from "../notify/templates";
import { parseBrandConfig } from "../../shared/brand/schema.ts";
import demoBrandJson from "../../../fixtures/brands/demo/brand.json?raw";

const SHELL = `<!doctype html><html lang="en"><head><title>Storefront</title></head><body></body></html>`;
const assets = { fetch: async () => new Response(SHELL, { headers: { "content-type": "text/html" } }) } as unknown as Fetcher;
const call = (url: string, init: RequestInit = {}, over: Record<string, unknown> = {}) => app.fetch(new Request(url, init), { ...env, ASSETS: assets, ...over } as unknown as Env);
const post = (url: string, body: unknown) => call(url, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `10.0.0.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify(body) });

beforeAll(applyMigrations);
beforeEach(() => clearBrandCache());

/** Scenarios written for these tests, on top of the eight shipped ones. */
const inline = (yaml: string, index: number) => ({ scenario: parseScenario(yaml), index });
const BASE = `title: t\nsummary: s\nlines:\n  - { sku: SIM-A, quantity: 1 }\n`;

describe("order events (OF-01)", () => {
  let orderId: string;
  beforeEach(async () => {
    const seeded = await seedScenario(env, SCENARIOS[0]!, 40 + Math.floor(Math.random() * 1000));
    orderId = seeded.orderId;
  });

  it("refuses to update or delete an event: the log is append-only", async () => {
    await recordEvent(env.DB, { orderId, key: "a", type: "note" });
    await expect(env.DB.prepare("UPDATE order_events SET type = 'x' WHERE order_id = ?1").bind(orderId).run()).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare("DELETE FROM order_events WHERE order_id = ?1").bind(orderId).run()).rejects.toThrow(/append-only/);
    expect((await listEvents(env.DB, orderId)).map((e) => e.key)).toEqual(["a"]);
  });

  it("records who acted and when, and moves the status in the same step", async () => {
    await recordEvent(env.DB, { orderId, key: "go", type: "status_changed", to: "placing", from: "paid", actor: { kind: "operator", id: "ash" }, at: "2026-01-05T11:00:00.000Z" });
    expect(await currentStatus(env.DB, orderId)).toBe("placing");
    const [event] = await listEvents(env.DB, orderId);
    expect(event).toMatchObject({ type: "status_changed", fromStatus: "paid", toStatus: "placing", actorKind: "operator", actorId: "ash", occurredAt: "2026-01-05T11:00:00.000Z" });
  });

  it("records a retried step once", async () => {
    expect((await recordEvent(env.DB, { orderId, key: "once", type: "note" })).recorded).toBe(true);
    expect((await recordEvent(env.DB, { orderId, key: "once", type: "note" })).recorded).toBe(false);
    expect((await recordEvent(env.DB, { orderId, key: "once2", type: "status_changed", from: "paid", to: "placing" })).recorded).toBe(true);
    expect((await recordEvent(env.DB, { orderId, key: "once2", type: "status_changed", from: "paid", to: "placing" })).recorded).toBe(false);
    expect((await listEvents(env.DB, orderId)).length).toBe(2);
  });

  it("refuses a move the state machine does not allow, and a move from the wrong state, writing nothing", async () => {
    await expect(recordEvent(env.DB, { orderId, key: "bad", type: "status_changed", to: "shipped" })).rejects.toThrow(InvalidTransitionError);
    await expect(recordEvent(env.DB, { orderId, key: "race", type: "status_changed", from: "awaitingVendor", to: "vendorConfirmed" })).rejects.toThrow(InvalidTransitionError);
    expect(await currentStatus(env.DB, orderId)).toBe("paid");
    expect(await listEvents(env.DB, orderId)).toEqual([]);
  });
});

describe("vendor adapters (OF-03)", () => {
  const request = baseRequest;

  for (const scenario of SCENARIOS) {
    conformance(`mock "${scenario.name}" primary`, () => MockAdapter.fromConfig({ scenario: scenario.name }));
    if (scenario.vendors.fallback) conformance(`mock "${scenario.name}" fallback`, () => MockAdapter.fromConfig({ scenario: scenario.name, role: "fallback" }));
  }

  // The assisted adapter answers within the same three shapes: needs_operator, with the order message in the task.
  for (const channel of ["wechat", "whatsapp", "email", "web"] as const) {
    conformance(`assisted "${channel}"`, () => AssistedAdapter.fromConfig({ channel }));
  }

  it("replays its attempts in order and repeats the last", async () => {
    const adapter = MockAdapter.fromConfig({ scenario: "price-increase" });
    expect((await adapter.placeOrder({ ...request, attempt: 1 })).status).toBe("rejected");
    expect((await adapter.placeOrder({ ...request, attempt: 2 })).status).toBe("placed");
    expect((await adapter.placeOrder({ ...request, attempt: 9 })).status).toBe("placed");
  });

  it("refuses an unknown scenario and an unknown adapter name", () => {
    expect(() => MockAdapter.fromConfig({ scenario: "nope" })).toThrow(/Unknown mock scenario/);
    expect(() => MockAdapter.fromConfig({ scenario: "happy-path", role: "fallback" })).toThrow(/no fallback/);
    expect(() => defaultRegistry().create("no-such-adapter", {}, env)).toThrow(UnknownAdapterError);
    expect(defaultRegistry().has("mock")).toBe(true);
  });

  it("registers a new adapter without touching the router", async () => {
    const registry = defaultRegistry().register("test-adapter", () => ({ kind: "api", placeOrder: async () => ({ status: "placed", vendorOrderRef: "X-1", costCents: 111, currency: "USD" }) }));
    const { orderId } = await seedScenario(env, SCENARIOS[0]!, 60);
    await env.DB.prepare("UPDATE vendor_offers SET adapter = 'test-adapter'").run();
    const order = (await loadOrder(env.DB, orderId))!;
    const outcome = await routeOrder(env, registry, order, 1, SIM_ORDERED_AT);
    expect(outcome.failed).toEqual([]);
    expect((await env.DB.prepare("SELECT vendor_order_ref AS r, cost_cents AS c FROM fulfillments WHERE order_id = ?1").bind(orderId).first<any>())).toEqual({ r: "X-1", c: 111 });
  });

  it("raises an operator task when an offer names an adapter that is not available or not set up, and when a line has no offer", async () => {
    const { orderId } = await seedScenario(env, SCENARIOS[0]!, 61);
    await env.DB.prepare("UPDATE vendor_offers SET adapter = 'ghost-adapter'").run();
    const order = (await loadOrder(env.DB, orderId))!;
    const outcome = await routeOrder(env, defaultRegistry(), order, 1, SIM_ORDERED_AT);
    expect(outcome.placed).toEqual([]);
    expect(outcome.failed[0]!.task.kind).toBe("adapter_unavailable");
    await env.DB.prepare("DELETE FROM vendor_offers").run();
    expect((await routeOrder(env, defaultRegistry(), order, 2, SIM_ORDERED_AT)).failed[0]!.reason).toBe("no_offer");
  });
});

describe("the FTC delay-notice rules in the workflow (BUSINESS_NOTES 2.6, OF-06)", () => {
  const types = (run: Awaited<ReturnType<typeof runScenario>>) => run.events.map((e) => e.type);
  const noticeEvents = (run: Awaited<ReturnType<typeof runScenario>>) => run.events.filter((e) => e.type === "delay_notice_sent");

  it("sends the first notice before the promised date, with a revised date within 30 days; silence keeps the order open", async () => {
    const { scenario, index } = inline(`name: late-ships\n${BASE}vendors:\n  primary:\n    confirm: { afterDays: 0.5 }\n    ship: [{ afterDays: 10, carrier: Demo Post, tracking: DP1 }]\n    deliver: { afterDays: 20 }\n`, 70);
    const run = await runScenario(env, scenario, index);
    const [notice] = noticeEvents(run);
    expect(noticeEvents(run)).toHaveLength(1);
    // Internal ship-by is day 2; promised is day 4: the notice goes out on day 2, before the promise.
    expect(Date.parse(notice!.occurredAt)).toBeLessThan(Date.parse("2026-01-09T10:00:00.000Z"));
    expect(Date.parse(String(notice!.detail.revisedShipBy)) - Date.parse(String(notice!.detail.promisedShipBy))).toBeLessThanOrEqual(30 * 86_400_000);
    expect(notice!.detail).toMatchObject({ round: 1, silenceIsConsent: true, cancelLink: true });
    expect(run.finalStatus).toBe("delivered");
    expect(run.emails.map((m) => m.subject)).toEqual([expect.stringMatching(/^Delay on /), expect.stringMatching(/has shipped$/), expect.stringMatching(/was delivered$/)]);
    expect(types(run).filter((t) => t === "status_changed").length).toBeGreaterThan(4);
  });

  it("asks for express consent on a second delay, and carries on when the customer confirms", async () => {
    const { scenario, index } = inline(`name: second-delay-yes\n${BASE}vendors:\n  primary:\n    confirm: { afterDays: 0.5 }\n    ship: [{ afterDays: 25, carrier: Demo Post, tracking: DP2 }]\n    deliver: { afterDays: 30 }\ncustomer: { confirmWait: true }\n`, 71);
    const run = await runScenario(env, scenario, index);
    const notices = noticeEvents(run);
    expect(notices.map((n) => n.detail.silenceIsConsent)).toEqual([true, false]);
    expect(types(run)).toContain("customer_consented");
    expect(run.emails.map((m) => m.subject)[1]).toMatch(/Please confirm/);
    expect(run.finalStatus).toBe("delivered");
  });

  it("cancels and refunds on a second delay the customer does not confirm, and records every notice", async () => {
    const { scenario, index } = inline(`name: second-delay-no\n${BASE}vendors:\n  primary:\n    confirm: { afterDays: 0.5 }\n`, 72);
    const run = await runScenario(env, scenario, index);
    expect(run.finalStatus).toBe("refunded");
    expect(noticeEvents(run)).toHaveLength(2);
    const refund = run.events.find((e) => e.type === "refund_issued")!;
    expect(refund.detail).toMatchObject({ reason: "no-consent", amountCents: 1499 });
    expect(refund.actorKind).toBe("system");
    expect(run.emails.at(-1)!.subject).toMatch(/^Refund for /);
    // Delay notices and the refund are all on the order's record.
    expect(types(run)).toEqual(expect.arrayContaining(["delay_notice_sent", "refund_issued", "email_sent"]));
  });

  it("refunds after the delay rounds run out even if the customer keeps confirming", async () => {
    const { scenario, index } = inline(`name: never-ships\n${BASE}vendors:\n  primary:\n    confirm: { afterDays: 0.5 }\ncustomer: { confirmWait: true }\n`, 73);
    const run = await runScenario(env, scenario, index);
    expect(run.finalStatus).toBe("refunded");
    expect(noticeEvents(run)).toHaveLength(3);
  });

  it("refunds an order that needs attention when the operator says so", async () => {
    const { scenario, index } = inline(`name: operator-refunds\n${BASE}vendors:\n  primary:\n    place: [{ status: rejected, reason: address_invalid }]\noperator: { action: refund, afterDays: 0.2 }\n`, 74);
    const run = await runScenario(env, scenario, index);
    expect(run.finalStatus).toBe("refunded");
    expect(run.events.find((e) => e.type === "refund_issued")!.actorKind).toBe("operator");
    expect(run.tasks.map((t) => t.kind)).toContain("placement_address_invalid");
  });

  it("puts the line with no vendor offer in front of an operator", async () => {
    const { scenario, index } = inline(`name: needs-op\n${BASE}vendors:\n  primary:\n    place: [{ status: needs_operator, title: Call the vendor }]\n`, 75);
    const run = await runScenario(env, scenario, index);
    expect(run.tasks.map((t) => t.title)).toContain("Call the vendor");
    expect(run.finalStatus).toBe("refunded");
  });
});

describe("event times", () => {
  it("uses the real time for a vendor event that carries no time of its own, as production events do", async () => {
    const { scenario } = inline(`name: no-time\n${BASE}vendors:\n  primary:\n    confirm: { afterDays: 0.5 }\n`, 97);
    const { orderId } = await seedScenario(env, scenario, 97);
    await using instance = await introspectWorkflowInstance(env.ORDER_WORKFLOW, orderId);
    await instance.modify(async (m) => {
      await m.disableSleeps();
      await m.mockEvent({ type: "vendor-confirmed", payload: {} });
      await m.forceEventTimeout({ name: "wait-shipped-1" });
      await m.forceEventTimeout({ name: "wait-shipped-2" });
      await m.forceEventTimeout({ name: "wait-shipped-3" });
      await m.forceEventTimeout({ name: "wait-shipped-4" });
      await m.forceEventTimeout({ name: "wait-consent-2" });
    });
    await env.ORDER_WORKFLOW.create({ id: orderId, params: { orderId, brandSlug: "sim" } });
    await instance.waitForStatus("complete");
    const confirmed = (await listEvents(env.DB, orderId)).find((e) => e.toStatus === "vendorConfirmed")!;
    expect(Math.abs(Date.now() - Date.parse(confirmed.occurredAt))).toBeLessThan(60_000);
  });
});

describe("customer links (OF-06) and the status page (OF-07)", () => {
  const brandHost = "http://sim.example.test";

  let counter = 200;
  async function delayedOrder(_unused: number, status = "late") {
    const index = counter++;
    const { orderId, number } = await seedScenario(env, SCENARIOS[0]!, index);
    const token = `token-${index}-0123456789abcdef`;
    await env.DB.prepare("UPDATE orders SET status = ?2, action_token_hash = ?3 WHERE id = ?1").bind(orderId, status, await sha256Hex(token)).run();
    return { orderId, number, token };
  }

  it("cancels a delayed order with a full refund, once", async () => {
    const { orderId, number, token } = await delayedOrder(80);
    const wrong = await post(`${brandHost}/api/orders/cancel`, { orderNumber: number, token: "wrong-token-0123456789abc" });
    expect(wrong.status).toBe(404);
    expect(await currentStatus(env.DB, orderId)).toBe("late");

    const ok = await post(`${brandHost}/api/orders/cancel`, { orderNumber: number, token });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ result: "done" });
    expect(await currentStatus(env.DB, orderId)).toBe("refunded");
    const events = await listEvents(env.DB, orderId);
    expect(events.find((e) => e.type === "refund_issued")).toMatchObject({ actorKind: "customer", detail: { amountCents: 1499, reason: "customer-cancelled" } });
    const mail = await env.DB.prepare("SELECT subject FROM email_outbox WHERE to_address = 'sam@example.test' AND subject LIKE 'Refund%' AND body_text LIKE ?1").bind(`%${number}%`).all();
    expect(mail.results).toHaveLength(1);

    const again = await post(`${brandHost}/api/orders/cancel`, { orderNumber: number, token });
    expect(await again.json()).toEqual({ result: "already" });
    expect((await listEvents(env.DB, orderId)).filter((e) => e.type === "refund_issued")).toHaveLength(1);
  });

  it("will not cancel an order that is not delayed, or on a bad token, or in another brand", async () => {
    for (const status of ["paid", "shipped", "delivered"]) {
      const { orderId, number, token } = await delayedOrder(81, status);
      expect((await post(`${brandHost}/api/orders/cancel`, { orderNumber: number, token })).status).toBe(409);
      expect(await currentStatus(env.DB, orderId)).toBe(status);
      await env.DB.prepare("DELETE FROM orders WHERE id = ?1").bind(orderId).run();
    }
    const { number, token } = await delayedOrder(82);
    expect((await post("http://other.example.test/api/orders/cancel", { orderNumber: number, token })).status).toBe(404);
    expect((await post(`${brandHost}/api/orders/cancel`, { orderNumber: number })).status).toBe(400);
    expect((await post(`${brandHost}/api/orders/keep`, { orderNumber: number, token })).status).toBe(409); // no consent was asked for
  });

  it("only takes 'keep my order' while the workflow is waiting for that answer", async () => {
    const { scenario } = inline(`name: keep-link\n${BASE}vendors:\n  primary:\n    confirm: { afterDays: 0.5 }\n`, 83);
    const { orderId } = await seedScenario(env, scenario, 83);
    await using instance = await introspectWorkflowInstance(env.ORDER_WORKFLOW, orderId);
    await instance.modify(async (m) => {
      await m.disableSleeps();
      await m.mockEvent({ type: "vendor-confirmed", payload: { at: "2026-01-05T12:00:00.000Z" } });
      await m.forceEventTimeout({ name: "wait-shipped-1" });
      await m.forceEventTimeout({ name: "wait-shipped-2" });
      await m.forceEventTimeout({ name: "wait-shipped-3" });
      await m.forceEventTimeout({ name: "wait-consent-3" });
    });
    await env.ORDER_WORKFLOW.create({ id: orderId, params: { orderId, brandSlug: "sim" } });
    const email = await until("the second notice", async () => (await env.DB.prepare("SELECT body_text AS t FROM email_outbox WHERE subject LIKE 'Please confirm%' AND brand_slug = 'sim' AND body_text LIKE '%SIM-1084%'").first<{ t: string }>()) ?? null);
    const link = /orders\/keep\?order=([^&\s\]]+)&token=([^\s\]]+)/.exec(email.t)!;
    const order = (await loadOrder(env.DB, orderId))!;
    expect(await keepWaiting(env, order, "not-the-token-0123456789")).toBe("bad_token");
    expect(await keepWaiting(env, order, link[2]!)).toBe("done");
    await until("the consent to be recorded", async () => (await listEvents(env.DB, orderId)).some((e) => e.type === "customer_consented"));
    expect(await keepWaiting(env, (await loadOrder(env.DB, orderId))!, link[2]!)).toMatch(/already|not_allowed/);
    await instance.waitForStatus("complete");
  }, 30_000);

  it("shows the customer the status, tracking and history of their order, and nothing internal", async () => {
    const run = await runScenario(env, SCENARIOS.find((s) => s.name === "partial-shipment")!, 84);
    const response = await post(`${brandHost}/api/orders/lookup`, { orderNumber: run.orderNumber, email: "sam@example.test" });
    expect(response.status).toBe(200);
    const body = (await response.json()) as any;
    expect(body.status).toBe("delivered");
    expect(body.tracking).toEqual([
      { carrier: "Demo Post", number: "DP400500600" },
      { carrier: "Demo Express", number: "DX400500601", note: "Second parcel left a different warehouse" },
    ]);
    const text = body.timeline.map((t: any) => t.text) as string[];
    expect(text[0]).toBe("Order placed");
    expect(text.some((t) => t.startsWith("Shipped with Demo Post"))).toBe(true);
    expect(text.at(-1)).toBe("Delivered");
    const raw = JSON.stringify(body);
    expect(raw).not.toMatch(/vendor|cost|MOCK-|sim-partial/i);
  });

  it("tells a delayed order's customer the new date", async () => {
    const { number, orderId } = await delayedOrder(85);
    await recordEvent(env.DB, { orderId, key: "n1", type: "delay_notice_sent", detail: { round: 1, revisedShipBy: "2026-01-23T10:00:00.000Z", silenceIsConsent: true } });
    const body = (await (await post(`${brandHost}/api/orders/lookup`, { orderNumber: number, email: "sam@example.test" })).json()) as any;
    expect(body).toMatchObject({ status: "late", expectedShipBy: "2026-01-23T10:00:00.000Z" });
  });
});

describe("refunds", () => {
  const STRIPE_BASE = "http://stripe.stand-in.test:12111";
  let calls: { url: string; headers: Headers; body: URLSearchParams }[] = [];
  beforeEach(() => {
    calls = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith(STRIPE_BASE)) throw new Error(`unexpected outside request: ${url}`);
      calls.push({ url, headers: new Headers(init?.headers), body: new URLSearchParams(String(init?.body ?? "")) });
      return new Response(JSON.stringify({ id: "re_test_1", object: "refund", status: "succeeded" }), { headers: { "content-type": "application/json" } });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("refunds the whole payment through the configured Stripe base URL, with the order as the idempotency key", async () => {
    const { orderId } = await seedScenario(env, SCENARIOS[0]!, 90);
    await env.DB.prepare("UPDATE orders SET status = 'late' WHERE id = ?1").bind(orderId).run();
    const stripeEnv = { ...env, PAYMENTS_MODE: "stripe", STRIPE_SECRET_KEY: "sk_test_placeholder", STRIPE_API_BASE: STRIPE_BASE } as unknown as Env;
    expect(await refundOrder(stripeEnv, orderId, { kind: "operator" }, "customer-cancelled")).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain("/v1/refunds");
    expect(calls[0]!.body.get("payment_intent")).toBe(`pi_fake_${orderId}`);
    expect(calls[0]!.headers.get("idempotency-key")).toBe(`refund-${orderId}`);
    expect((await listEvents(env.DB, orderId)).find((e) => e.type === "refund_issued")!.detail.reference).toBe("re_test_1");
    expect(await refundOrder(stripeEnv, orderId, { kind: "operator" }, "customer-cancelled")).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("does not refund an order that already shipped, and does not move it", async () => {
    const { orderId } = await seedScenario(env, SCENARIOS[0]!, 91);
    await env.DB.prepare("UPDATE orders SET status = 'shipped' WHERE id = ?1").bind(orderId).run();
    await expect(refundOrder(env, orderId, { kind: "operator" }, "customer-cancelled")).rejects.toThrow(/cannot be refunded/);
    expect(await currentStatus(env.DB, orderId)).toBe("shipped");
    expect(calls).toHaveLength(0);
    expect(await cancelByCustomer(env, (await loadOrder(env.DB, orderId))!, "x", undefined)).toBe("bad_token");
  });
});

describe("brand emails (BT-04, OF-06)", () => {
  const parsed = parseBrandConfig(JSON.parse(demoBrandJson));
  if (!parsed.ok) throw new Error("demo brand is invalid");
  const brand = parsed.brand;
  const order = { number: "SUN-1001", email: "sam@example.test", customerName: "Sam <b>Shopper</b>", currency: "USD", subtotalCents: 1499, shippingCents: 499, discountCents: 0, totalCents: 1998, items: [{ title: "Orbit spinner", variantTitle: "Silver", quantity: 1, unitPriceCents: 1499 }] };
  const contents: EmailContent[] = [
    { kind: "confirmation", lookupUrl: "https://demo.example.test/orders/lookup" },
    { kind: "delay-notice", revisedShipBy: "2026-01-23T10:00:00.000Z", cancelUrl: "https://demo.example.test/orders/cancel?order=SUN-1001&token=abc", lookupUrl: "https://demo.example.test/orders/lookup" },
    { kind: "wait-confirmation", revisedShipBy: "2026-02-06T10:00:00.000Z", keepUrl: "https://demo.example.test/orders/keep?order=SUN-1001&token=abc", cancelUrl: "https://demo.example.test/orders/cancel?order=SUN-1001&token=abc", answerBy: "2026-01-30T10:00:00.000Z" },
    { kind: "shipped", allShipped: true, lookupUrl: "https://demo.example.test/orders/lookup", parcels: [{ carrier: "Demo Post", trackingNumber: "DP1", items: ["Orbit spinner"] }] },
    { kind: "delivered", lookupUrl: "https://demo.example.test/orders/lookup" },
    { kind: "refund", amountCents: 1998, reason: "customer-cancelled" },
  ];

  for (const content of contents) {
    it(`${content.kind}: the brand's name and colors, an escaped name, and a plain-text part`, async () => {
      const mail = await renderEmail(brand, order, content);
      expect(mail.subject).toContain(content.kind === "wait-confirmation" ? "SUN-1001" : brand.name);
      expect(mail.to).toBe("sam@example.test");
      expect(mail.fromName).toBe(brand.name);
      expect(mail.html).toContain(brand.theme.palette.primary);
      expect(mail.html).toContain(brand.name);
      expect(mail.html).not.toContain("<b>Shopper</b>");
      expect(mail.text).toContain("Sam");
      expect(mail.text).toContain("SUN-1001");
    });
  }

  it("the delay notice gives the new date, a cancel link and a full refund, with no deadline for silence", async () => {
    const mail = await renderEmail(brand, order, contents[1]!);
    expect(mail.text).toContain("January 23, 2026");
    expect(mail.text).toContain("orders/cancel?order=SUN-1001&token=abc");
    expect(mail.text).toMatch(/full refund/i);
    expect(mail.text).toMatch(/do not need to do anything/i);
  });

  it("the second notice asks for an answer by a date, and says what happens without one", async () => {
    const mail = await renderEmail(brand, order, contents[2]!);
    expect(mail.text).toContain("January 30, 2026");
    expect(mail.text).toMatch(/cancel the order and refund you in full/);
    expect(mail.text).toContain("orders/keep?order=SUN-1001&token=abc");
  });

  it("sendOrderEmail sends once per key", async () => {
    const { orderId } = await seedScenario(env, SCENARIOS[0]!, 95);
    const row = (await loadOrder(env.DB, orderId))!;
    await sendOrderEmail(env, row, "x", { kind: "delivered", lookupUrl: "https://sim.example.test/orders/lookup" });
    await sendOrderEmail(env, row, "x", { kind: "delivered", lookupUrl: "https://sim.example.test/orders/lookup" });
    const sent = await env.DB.prepare("SELECT count(*) AS n FROM email_outbox WHERE body_text LIKE ?1 AND subject LIKE '%was delivered'").bind(`%${row.number}%`).first<{ n: number }>();
    expect(sent!.n).toBe(1);
  });
});

describe("development vendor events", () => {
  it("answer 404 outside development and test, and for an unknown order", async () => {
    const { number } = await seedScenario(env, SCENARIOS[0]!, 96);
    const url = `http://sim.example.test/api/dev/orders/${number}/vendor-events`;
    const prod = await call(url, { method: "POST" }, { APP_ENV: "production" });
    expect(prod.status).toBe(404);
    expect((await call("http://sim.example.test/api/dev/orders/NOPE-1/vendor-events", { method: "POST" })).status).toBe(404);
  });
});
