import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { clearBrandCache } from "../brand/resolve";
import { WebhookSignatureError, VendorTransientError } from "./adapters/http";
import { BuckyDropAdapter } from "./adapters/buckydrop";
import { CjAdapter } from "./adapters/cj";
import { defaultRegistry } from "./adapters/registry";
import { VendorNotConfiguredError, type PlaceOrderRequest } from "./adapters/types";
import { placeApprovedLine, routeOrder } from "./router";
import { applyVendorUpdate, syncTracking } from "./sync";
import app from "../index";
import { completeTask, type TaskRow } from "../admin/task-actions";
import { listEvents } from "../orders/events";
import { loadOrder } from "../orders/lifecycle";
import { SCENARIOS } from "./scenarios";
import { seedScenario, SIM_ORDERED_AT, until } from "../simulator/run";
import { baseRequest, conformance } from "../test/conformance";
import { applyMigrations } from "../test/migrate";
import { BD_BASE, BuckyStandIn, CjStandIn, installVendorStandIns, standInEnv, fill } from "../test/vendor-stand-in";
import { introspectWorkflowInstance } from "cloudflare:test";
import buckyRaw from "../../../fixtures/vendor-http/buckydrop.json?raw";

// OF-03, OF-05, AQ-03: the CJ and BuckyDrop adapters against stand-in servers that replay the recorded fixtures
// in fixtures/vendor-http. No test here reaches a real vendor.

const bucky = JSON.parse(buckyRaw) as Record<string, any>;
const vendorEnv = (extra: Record<string, unknown> = {}) => ({ ...env, ...standInEnv(), ...extra }) as unknown as Env;

let cj: CjStandIn;
let bd: BuckyStandIn;
beforeAll(applyMigrations);
beforeEach(async () => {
  clearBrandCache();
  const standIns = installVendorStandIns();
  cj = standIns.cj;
  bd = standIns.bucky;
  await env.DB.prepare("DELETE FROM vendor_tokens").run();
  // Each test places its own orders; leave nothing of an earlier one for the tracking poll to find.
  await env.DB.prepare("DELETE FROM fulfillments").run();
  await env.DB.prepare("DELETE FROM operator_tasks").run();
});
afterEach(() => vi.unstubAllGlobals());

const AUTO = { autoPay: true, limitCents: 5000, limitCurrency: "USD", approved: false };
const HOLD = { autoPay: false, limitCents: 0, limitCurrency: "USD", approved: false };

const cjRequest = (over: Partial<PlaceOrderRequest> = {}): PlaceOrderRequest => ({
  ...baseRequest,
  idempotencyKey: `cj-${Math.random()}`,
  item: { sku: "SIM-A", vendorSku: "VID-DEMO-1", title: "Orbit spinner", variantTitle: "Silver", quantity: 1 },
  offer: { id: "o", vendorId: "v", vendorName: "Demo CJ", costCents: 640, currency: "USD", config: { logisticName: "Demo Packet", fromCountryCode: "CN" } },
  payment: AUTO,
  ...over,
});
const cjAdapter = (config: Record<string, unknown> = { logisticName: "Demo Packet" }) => CjAdapter.fromConfig(config, vendorEnv());

const bdRequest = (over: Partial<PlaceOrderRequest> = {}): PlaceOrderRequest => ({
  ...baseRequest,
  idempotencyKey: `bd-${Math.random()}`,
  item: { sku: "SIM-A", vendorSku: "SKU-DEMO-1", title: "Orbit spinner", variantTitle: "Silver", quantity: 2 },
  offer: { id: "o", vendorId: "v", vendorName: "Demo BuckyDrop", costCents: 640, currency: "USD", config: {} },
  payment: AUTO,
  ...over,
});
const BD_CONFIG = { spuCode: "SPU-DEMO-1", platform: "TB", productPriceCny: 12.34 };
const bdAdapter = (config: Record<string, unknown> = BD_CONFIG, over: Record<string, unknown> = {}) => BuckyDropAdapter.fromConfig(config, vendorEnv(over));

describe("the shared conformance suite (OF-03)", () => {
  // The same function the mock and assisted adapters pass: one of the three shapes, the same answer twice.
  conformance("cj, paying automatically", () => cjAdapter(), cjRequest({ idempotencyKey: "conf-cj-auto" }));
  conformance("cj, waiting for approval", () => cjAdapter(), cjRequest({ idempotencyKey: "conf-cj-hold", payment: HOLD }));
  conformance("buckydrop, paying automatically", () => bdAdapter(), bdRequest({ idempotencyKey: "conf-bd-auto" }));
  conformance("buckydrop, waiting for approval", () => bdAdapter(), bdRequest({ idempotencyKey: "conf-bd-hold", payment: HOLD }));
});

describe("CJ adapter (OF-03, OF-05)", () => {
  it("creates the order without payment (payType 3), then pays from the balance when the policy allows", async () => {
    const result = await cjAdapter().placeOrder(cjRequest());
    expect(result).toMatchObject({ status: "placed", costCents: 815, currency: "USD", paidBy: "auto_pay" });
    const create = cj.calls.find((c) => c.path === "/shopping/order/createOrderV2")!;
    expect(create.headers.get("CJ-Access-Token")).toBe("cj-access-token-1");
    expect(create.body).toMatchObject({ payType: 3, logisticName: "Demo Packet", fromCountryCode: "CN", shippingCountryCode: "US", products: [{ vid: "VID-DEMO-1", quantity: 1 }] });
    expect(create.body.orderNumber.length).toBeLessThanOrEqual(50);
    // Our own order number is looked up first, so a repeat never creates twice.
    expect(cj.calls.map((c) => c.path).slice(0, 3)).toEqual(["/authentication/getAccessToken", "/shopping/order/getOrderDetail", "/shopping/order/createOrderV2"]);
    expect(cj.created()).toBe(1);
    expect(cj.paid()).toBe(1);
  });

  it("does not pay a vendor that has auto-pay off, or a payment over the limit, and asks the operator", async () => {
    for (const payment of [HOLD, { ...AUTO, limitCents: 814 }, { ...AUTO, limitCurrency: "EUR" }]) {
      const result = await cjAdapter().placeOrder(cjRequest({ payment }));
      expect(result).toMatchObject({ status: "needs_operator", task: { kind: "approve_vendor_payment", detail: { amountCents: 815, currency: "USD" } } });
    }
    expect(cj.paid()).toBe(0);
    expect(cj.created()).toBe(3);
  });

  it("pays once an operator has approved, whatever the limit, and never twice", async () => {
    const request = cjRequest({ payment: HOLD });
    const first = await cjAdapter().placeOrder(request);
    expect(first.status).toBe("needs_operator");
    const approved = { ...request, payment: { ...HOLD, approved: true } };
    const placed = await cjAdapter().placeOrder(approved);
    expect(placed).toMatchObject({ status: "placed", paidBy: "operator_approved" });
    // The order the first call made is the one that is paid: no second order.
    expect(cj.created()).toBe(1);
    expect(cj.paid()).toBe(1);
    expect(await cjAdapter().placeOrder(approved)).toMatchObject({ status: "placed" });
    expect(cj.paid()).toBe(1);
    expect(cj.calls.find((c) => c.path === "/shopping/pay/payBalanceV2")!.body.shipmentOrderId).toMatch(/^CJ-SHIP-/);
  });

  it("reuses its token, refreshes it when it is near its end, and asks for a new one only when both are", async () => {
    await cjAdapter().placeOrder(cjRequest());
    await cjAdapter().placeOrder(cjRequest());
    expect(cj.tokensIssued).toBe(1);
    await env.DB.prepare("UPDATE vendor_tokens SET access_expires_at = '2000-01-01T00:00:00Z' WHERE adapter = 'cj'").run();
    await cjAdapter().placeOrder(cjRequest());
    expect(cj.refreshes).toBe(1);
    expect(cj.tokensIssued).toBe(1);
    expect((await env.DB.prepare("SELECT access_token FROM vendor_tokens WHERE adapter = 'cj'").first<{ access_token: string }>())!.access_token).toBe("cj-access-token-2");
    await env.DB.prepare("UPDATE vendor_tokens SET access_expires_at = '2000-01-01T00:00:00Z', refresh_expires_at = '2000-01-01T00:00:00Z' WHERE adapter = 'cj'").run();
    await cjAdapter().placeOrder(cjRequest());
    expect(cj.tokensIssued).toBe(2);
  });

  it("gets a new token and tries once more when CJ says authentication failed", async () => {
    await cjAdapter().placeOrder(cjRequest());
    cj.failAuthOnce = true;
    const before = cj.tokensIssued + cj.refreshes;
    expect((await cjAdapter().placeOrder(cjRequest())).status).toBe("placed");
    expect(cj.tokensIssued + cj.refreshes).toBe(before + 1);
  });

  it("treats a busy CJ as something to retry, and a refused address as a rejection", async () => {
    await cjAdapter().placeOrder(cjRequest());
    cj.busyOnce = true;
    await expect(cjAdapter().placeOrder(cjRequest())).rejects.toBeInstanceOf(VendorTransientError);
    const refused = await cjAdapter().placeOrder(cjRequest({ shipTo: { ...baseRequest.shipTo, postalCode: "" } }));
    expect(refused).toMatchObject({ status: "rejected", reason: "address_invalid" });
  });

  it("is not set up without its key, and asks for settings when the offer lacks them", async () => {
    expect(() => CjAdapter.fromConfig({}, { ...env, CJ_API_KEY: undefined } as unknown as Env)).toThrow(VendorNotConfiguredError);
    const calls = cj.calls.length;
    expect(await cjAdapter({}).placeOrder(cjRequest())).toMatchObject({ status: "needs_operator", task: { kind: "adapter_misconfigured" } });
    expect(await cjAdapter().placeOrder(cjRequest({ item: { ...cjRequest().item, vendorSku: "" } }))).toMatchObject({ task: { kind: "adapter_misconfigured" } });
    expect(cj.calls.length).toBe(calls);
  });

  it("reports an order's status and tracking", async () => {
    const adapter = cjAdapter();
    const placed = await adapter.placeOrder(cjRequest());
    const ref = placed.status === "placed" ? placed.vendorOrderRef : "";
    expect(ref).toMatch(/^CJ-ORDER-\d+$/);
    expect(await adapter.getStatus!(ref)).toEqual({ status: "confirmed" });
    cj.setStatus(ref, "SHIPPED");
    expect(await adapter.getStatus!(ref)).toEqual({ status: "shipped", trackingNumber: "DEMOCJ123456789", carrier: "Demo Post" });
    cj.setStatus(ref, "DELIVERED");
    expect(await adapter.getStatus!(ref)).toMatchObject({ status: "delivered" });
    cj.setStatus(ref, "CANCELLED");
    expect(await adapter.getStatus!(ref)).toMatchObject({ status: "cancelled" });
    expect(await adapter.getStatus!("CJ-NOPE")).toMatchObject({ status: "unknown" });
  });
});

describe("BuckyDrop adapter (OF-03, OF-05)", () => {
  it("signs every request with MD5(appCode + body + timestamp + appSecret)", async () => {
    expect(await bdAdapter().placeOrder(bdRequest())).toMatchObject({ status: "placed", costCents: 1280, currency: "USD", paidBy: "auto_pay" });
    expect(bd.signaturesChecked).toBe(1);
    // A wrong secret is refused by the stand-in with BuckyDrop's own bad-signature code.
    const wrong = await bdAdapter(BD_CONFIG, { BUCKYDROP_APP_SECRET: "not-the-secret" }).placeOrder(bdRequest());
    expect(wrong).toMatchObject({ status: "rejected", reason: "other", detail: expect.stringContaining("70000016") });
  });

  it("uses a stable partnerOrderNo of at most 32 characters, and sends the product BuckyDrop needs", async () => {
    const request = bdRequest({ idempotencyKey: "same-line", orderNumber: "SUN-1001" });
    await bdAdapter().placeOrder(request);
    await bdAdapter().placeOrder({ ...request, attempt: 2 });
    const creates = bd.calls.filter((c) => c.path.endsWith("/shop-order/create"));
    expect(creates).toHaveLength(2);
    expect(creates[0]!.body.partnerOrderNo).toBe(creates[1]!.body.partnerOrderNo);
    expect(creates[0]!.body.partnerOrderNo.length).toBeLessThanOrEqual(32);
    expect(creates[0]!.body.partnerOrderNo.startsWith("SUN-1001-")).toBe(true);
    expect(creates[0]!.body.productList).toEqual([{ productCount: 2, productName: "Orbit spinner", skuCode: "SKU-DEMO-1", spuCode: "SPU-DEMO-1", platform: "TB", productPrice: 12.34 }]);
    expect(creates[0]!.body.contactPhone).toBe("0000000000");
    expect(creates[0]!.query.get("appCode")).toBe("demo-app-code");
    await bdAdapter({ ...BD_CONFIG, contactPhone: "+1 555 0100" }).placeOrder({ ...request, idempotencyKey: "with-phone" });
    expect(bd.calls.filter((c) => c.path.endsWith("/shop-order/create")).at(-1)!.body.contactPhone).toBe("+1 555 0100");
    // Another line gets another number.
    await bdAdapter().placeOrder({ ...request, idempotencyKey: "other-line" });
    expect(bd.calls.filter((c) => c.path.endsWith("/shop-order/create")).at(-1)!.body.partnerOrderNo).not.toBe(creates[0]!.body.partnerOrderNo);
  });

  it("treats error 70010136 as already created, once the order is found", async () => {
    const request = bdRequest({ idempotencyKey: "dup" });
    const first = await bdAdapter().placeOrder(request);
    bd.nextCreate = "alreadyCreated";
    expect(await bdAdapter().placeOrder(request)).toEqual(first);
    expect(bd.orders.size).toBe(1);
    // "Already used" for an order BuckyDrop cannot find is not believed: try again later.
    bd.nextCreate = "alreadyCreated";
    await expect(bdAdapter().placeOrder(bdRequest({ idempotencyKey: "ghost" }))).rejects.toBeInstanceOf(VendorTransientError);
  });

  it("retries a concurrent duplicate (70010102) and tells the operator about a low balance", async () => {
    bd.nextCreate = "concurrentDuplicate";
    await expect(bdAdapter().placeOrder(bdRequest())).rejects.toBeInstanceOf(VendorTransientError);
    bd.nextCreate = "lowBalance";
    expect(await bdAdapter().placeOrder(bdRequest())).toMatchObject({ status: "needs_operator", task: { kind: "vendor_balance_low" } });
  });

  it("creates nothing until the payment is allowed: creating the order is what spends the money", async () => {
    const request = bdRequest({ idempotencyKey: "gate", payment: HOLD });
    expect(await bdAdapter().placeOrder(request)).toMatchObject({ status: "needs_operator", task: { kind: "approve_vendor_payment", detail: { amountCents: 1280 } } });
    expect(bd.created()).toBe(0);
    expect(await bdAdapter().placeOrder({ ...request, payment: { ...AUTO, limitCents: 1279 } })).toMatchObject({ status: "needs_operator" });
    expect(bd.created()).toBe(0);
    expect(await bdAdapter().placeOrder({ ...request, payment: { ...HOLD, approved: true } })).toMatchObject({ status: "placed", paidBy: "operator_approved" });
    expect(bd.created()).toBe(1);
  });

  it("asks for settings when the offer lacks them, and is not set up without credentials", async () => {
    expect(await bdAdapter({}).placeOrder(bdRequest())).toMatchObject({ task: { kind: "adapter_misconfigured" } });
    expect(await bdAdapter({ ...BD_CONFIG, productPriceCny: 12.345 }).placeOrder(bdRequest())).toMatchObject({ task: { kind: "adapter_misconfigured" } });
    expect(bd.calls).toHaveLength(0);
    expect(() => BuckyDropAdapter.fromConfig(BD_CONFIG, { ...env, BUCKYDROP_APP_SECRET: undefined } as unknown as Env)).toThrow(VendorNotConfiguredError);
  });

  it("reports an order's status and tracking, and can cancel one that has not been submitted", async () => {
    const adapter = bdAdapter();
    const placed = await adapter.placeOrder(bdRequest());
    const ref = placed.status === "placed" ? placed.vendorOrderRef : "";
    expect(await adapter.getStatus!(ref)).toMatchObject({ status: "unknown" });
    bd.orders.set(ref, "ordered");
    expect(await adapter.getStatus!(ref)).toEqual({ status: "confirmed" });
    bd.orders.set(ref, "shipped");
    expect(await adapter.getStatus!(ref)).toEqual({ status: "shipped", trackingNumber: "DEMOBD987654321", carrier: "Demo Post" });
    bd.deliveredTrace = true;
    expect(await adapter.getStatus!(ref)).toMatchObject({ status: "delivered" });
    await expect(adapter.cancel!(ref)).rejects.toThrow(/would not cancel/);
    bd.orders.set(ref, "created");
    await adapter.cancel!(ref);
    expect(await adapter.getStatus!(ref)).toMatchObject({ status: "cancelled" });
    expect(await adapter.getStatus!("NOPE")).toMatchObject({ status: "unknown" });
  });

  describe("webhook (signature-checked)", () => {
    const REF = "SUN-1001-abcdef0123";
    it("reads a shipped notice and a cancelled notice, and ignores one it has no use for", async () => {
      const adapter = bdAdapter();
      expect(await adapter.parseWebhook(await bd.webhook(fill(bucky.webhookParcelShipped, { partnerOrderNo: REF })))).toEqual({ status: "shipped", vendorOrderRefs: [REF] });
      expect(await adapter.parseWebhook(await bd.webhook(fill(bucky.webhookOrderCancelled, { partnerOrderNo: REF })))).toMatchObject({ status: "cancelled", vendorOrderRefs: [REF] });
      expect(await adapter.parseWebhook(await bd.webhook(bucky.webhookPaymentSuccess))).toBeNull();
    });

    it("refuses a bad signature, a tampered body and another app's code", async () => {
      const adapter = bdAdapter();
      const body = fill(bucky.webhookParcelShipped, { partnerOrderNo: REF });
      await expect(adapter.parseWebhook(await bd.webhook(body, { secret: "wrong" }))).rejects.toBeInstanceOf(WebhookSignatureError);
      const good = await bd.webhook(body);
      const tampered = new Request(good.url, { method: "POST", body: JSON.stringify({ ...body, notifyType: "10" }) });
      await expect(adapter.parseWebhook(tampered)).rejects.toBeInstanceOf(WebhookSignatureError);
      await expect(adapter.parseWebhook(new Request(good.url.replace("appCode=demo-app-code", "appCode=other"), { method: "POST", body: await good.text() }))).rejects.toBeInstanceOf(WebhookSignatureError);
      await expect(adapter.parseWebhook(new Request("https://store.example.test/api/webhooks/buckydrop", { method: "POST", body: "{}" }))).rejects.toBeInstanceOf(WebhookSignatureError);
    });
  });
});

// ---- Through the router, the admin task, the tracking sync, the webhook route and the cron job -----------------

interface Sent {
  orderId: string;
  type: string;
  payload: Record<string, unknown>;
}

/** An environment whose workflow binding only records the events it is sent. */
function recordingEnv(extra: Record<string, unknown> = {}) {
  const sent: Sent[] = [];
  const workflow = { get: async (orderId: string) => ({ sendEvent: async (e: { type: string; payload: Record<string, unknown> }) => void sent.push({ orderId, ...e }) }) };
  return { sent, env: vendorEnv({ ORDER_WORKFLOW: workflow, ...extra }) };
}

let counter = 700;
/** A made-up order whose offers use `adapter`, for a vendor with the given auto-pay rule. Not started as a workflow. */
async function seeded(adapter: "cj" | "buckydrop", vendor: { autoPay: boolean; limitCents?: number } = { autoPay: false }, status = "awaitingVendor") {
  const { orderId, number } = await seedScenario(env, SCENARIOS[0]!, counter++);
  const config = adapter === "cj" ? { logisticName: "Demo Packet" } : BD_CONFIG;
  await env.DB.prepare("UPDATE vendor_offers SET adapter = ?1, adapter_config = ?2, vendor_sku = 'VENDOR-SKU-1', cost_cents = 640").bind(adapter, JSON.stringify(config)).run();
  await env.DB.prepare("UPDATE vendors SET auto_pay = ?1, auto_pay_limit_cents = ?2").bind(vendor.autoPay ? 1 : 0, vendor.limitCents ?? 0).run();
  await env.DB.prepare("UPDATE orders SET status = ?2 WHERE id = ?1").bind(orderId, status).run();
  return { orderId, number };
}
const lineOf = (orderId: string) => env.DB.prepare("SELECT * FROM fulfillments WHERE order_id = ?1").bind(orderId).first<any>();
const tasksOf = (orderId: string, kind: string) => env.DB.prepare("SELECT * FROM operator_tasks WHERE order_id = ?1 AND kind = ?2").bind(orderId, kind).all<TaskRow>().then((r) => r.results);

describe("auto-pay and approval through the router and the admin task (OF-05)", () => {
  it("holds the payment and opens an approval task when the vendor has auto-pay off; the operator's approval pays", async () => {
    const { orderId } = await seeded("cj");
    const { env: e } = recordingEnv();
    const order = (await loadOrder(env.DB, orderId))!;
    const outcome = await routeOrder(e, defaultRegistry(), order, 1, SIM_ORDERED_AT);
    expect(outcome).toMatchObject({ failed: [], handedToOperator: [expect.any(String)] });
    expect(await lineOf(orderId)).toMatchObject({ vendor_order_ref: expect.stringMatching(/^CJ-ORDER-\d+$/), payment_method: "awaiting_approval", status: "placed", cost_cents: 815 });
    expect(cj.paid()).toBe(0);
    const [task] = await tasksOf(orderId, "approve_vendor_payment");
    expect(JSON.parse(task!.detail)).toMatchObject({ amountCents: 815, currency: "USD", reason: "auto_pay_off", fulfillmentId: expect.any(String) });

    const done = await completeTask(e, task!, { action: "approve" }, "ash@example.test");
    expect(done.status).toBe(200);
    expect(cj.paid()).toBe(1);
    expect(cj.created()).toBe(1);
    expect(await lineOf(orderId)).toMatchObject({ vendor_order_ref: expect.stringMatching(/^CJ-ORDER-/), payment_method: "account_balance", cost_cents: 815 });
    const placed = (await listEvents(env.DB, orderId)).find((ev) => ev.type === "vendor_placed")!;
    expect(placed).toMatchObject({ actorKind: "operator", actorId: "ash@example.test", detail: { paidBy: "operator_approved" } });
    // A second approval changes nothing and pays nothing.
    expect((await completeTask(e, { ...task!, status: "done" }, { action: "approve" }, "ash")).status).toBe(409);
    expect(cj.paid()).toBe(1);
  });

  it("pays at once when the vendor has auto-pay on and the payment is within its limit, and holds one above it", async () => {
    const within = await seeded("cj", { autoPay: true, limitCents: 815 });
    const { env: e } = recordingEnv();
    await routeOrder(e, defaultRegistry(), (await loadOrder(env.DB, within.orderId))!, 1, SIM_ORDERED_AT);
    expect(await lineOf(within.orderId)).toMatchObject({ vendor_order_ref: expect.stringMatching(/^CJ-ORDER-/), payment_method: "account_balance" });
    expect((await listEvents(env.DB, within.orderId)).find((ev) => ev.type === "vendor_placed")!.detail.paidBy).toBe("auto_pay");
    expect(cj.paid()).toBe(1);
    expect(await tasksOf(within.orderId, "approve_vendor_payment")).toHaveLength(0);

    const above = await seeded("cj", { autoPay: true, limitCents: 814 });
    await routeOrder(e, defaultRegistry(), (await loadOrder(env.DB, above.orderId))!, 1, SIM_ORDERED_AT);
    expect(cj.paid()).toBe(1);
    expect((await tasksOf(above.orderId, "approve_vendor_payment"))[0]!.detail).toContain('"over_limit"');
  });

  it("makes no BuckyDrop order until approved; declining pays nothing and frees the line", async () => {
    const { orderId } = await seeded("buckydrop");
    const { env: e } = recordingEnv();
    await routeOrder(e, defaultRegistry(), (await loadOrder(env.DB, orderId))!, 1, SIM_ORDERED_AT);
    expect(bd.created()).toBe(0);
    const [task] = await tasksOf(orderId, "approve_vendor_payment");
    expect((await completeTask(e, task!, { action: "decline", note: "too dear" }, "ash")).status).toBe(200);
    expect(bd.created()).toBe(0);
    expect(await lineOf(orderId)).toBeNull();
    expect((await listEvents(env.DB, orderId)).some((ev) => ev.type === "vendor_payment_declined")).toBe(true);

    // The freed line can be placed again, and this time the operator approves.
    await routeOrder(e, defaultRegistry(), (await loadOrder(env.DB, orderId))!, 2, SIM_ORDERED_AT);
    const [again] = (await tasksOf(orderId, "approve_vendor_payment")).filter((t) => t.status === "open");
    expect((await completeTask(e, again!, { action: "approve" }, "ash")).status).toBe(200);
    expect(bd.created()).toBe(1);
    expect((await lineOf(orderId)).vendor_order_ref.length).toBeLessThanOrEqual(32);
  });

  it("explains itself when the vendor cannot take the payment, and when the line is not waiting", async () => {
    const { orderId } = await seeded("cj");
    const { env: e } = recordingEnv();
    await routeOrder(e, defaultRegistry(), (await loadOrder(env.DB, orderId))!, 1, SIM_ORDERED_AT);
    const [task] = await tasksOf(orderId, "approve_vendor_payment");
    const noKey = { ...e, CJ_API_KEY: undefined } as unknown as Env;
    const refused = await completeTask(noKey, task!, { action: "approve" }, "ash");
    expect(refused).toMatchObject({ status: 409, body: { error: "payment_not_made", message: expect.stringContaining("CJ_API_KEY") } });
    expect((await lineOf(orderId)).payment_method).toBe("awaiting_approval");
    expect((await completeTask(e, task!, { action: "maybe" }, "ash")).status).toBe(400);
    const order = (await loadOrder(env.DB, orderId))!;
    expect(await placeApprovedLine(e, defaultRegistry(), order, "ful_nope", "ash", SIM_ORDERED_AT)).toMatchObject({ ok: false });
  });
});

describe("tracking sync (OF-03)", () => {
  it("turns what CJ reports into the events the workflow waits for, each once", async () => {
    const { orderId } = await seeded("cj", { autoPay: true, limitCents: 5000 });
    const { env: e, sent } = recordingEnv();
    await routeOrder(e, defaultRegistry(), (await loadOrder(env.DB, orderId))!, 1, SIM_ORDERED_AT);
    const ref = ((await lineOf(orderId)).vendor_order_ref as string);

    expect(await syncTracking(e)).toEqual({ checked: 1, updated: 1, errors: 0 });
    expect(sent.map((s) => s.type)).toEqual(["vendor-confirmed"]);
    // Nothing new, nothing sent.
    expect(await syncTracking(e)).toMatchObject({ updated: 0 });
    expect(sent).toHaveLength(1);

    cj.setStatus(ref, "SHIPPED");
    await syncTracking(e);
    expect(sent.at(-1)).toMatchObject({ orderId, type: "shipped", payload: { carrier: "Demo Post", trackingNumber: "DEMOCJ123456789", skus: ["SIM-A"] } });
    await syncTracking(e);
    expect(sent.filter((s) => s.type === "shipped")).toHaveLength(1);

    cj.setStatus(ref, "DELIVERED");
    await syncTracking(e);
    expect(sent.map((s) => s.type)).toEqual(["vendor-confirmed", "shipped", "delivered"]);
    // A delivered line is done being polled.
    expect(await syncTracking(e)).toMatchObject({ checked: 0 });
  });

  it("sends confirmation before shipping when the first thing seen is already shipped, and retries after the operator was asked", async () => {
    const { orderId } = await seeded("cj", { autoPay: true, limitCents: 5000 }, "needsAttention");
    const { env: e, sent } = recordingEnv();
    await routeOrder(e, defaultRegistry(), (await loadOrder(env.DB, orderId))!, 1, SIM_ORDERED_AT);
    cj.setStatus((await lineOf(orderId)).vendor_order_ref, "SHIPPED");
    await syncTracking(e);
    expect(sent.map((s) => `${s.type}${s.type === "operator-resolved" ? `:${String(s.payload.action)}` : ""}`)).toEqual(["operator-resolved:retry", "vendor-confirmed", "shipped"]);
  });

  it("does not poll a line that is waiting for the operator, and tells the operator when a vendor cancels", async () => {
    const waiting = await seeded("cj");
    const { env: e, sent } = recordingEnv();
    await routeOrder(e, defaultRegistry(), (await loadOrder(env.DB, waiting.orderId))!, 1, SIM_ORDERED_AT);
    expect(await syncTracking(e)).toMatchObject({ checked: 0 });

    const { orderId } = await seeded("cj", { autoPay: true, limitCents: 5000 });
    await routeOrder(e, defaultRegistry(), (await loadOrder(env.DB, orderId))!, 1, SIM_ORDERED_AT);
    cj.setStatus((await lineOf(orderId)).vendor_order_ref, "CANCELLED");
    await syncTracking(e);
    await syncTracking(e);
    expect(await tasksOf(orderId, "vendor_order_cancelled")).toHaveLength(1);
    expect(sent).toHaveLength(0);
  });

  it("carries on past an order the vendor cannot answer for, and skips a vendor with no credentials", async () => {
    const { orderId } = await seeded("cj", { autoPay: true, limitCents: 5000 });
    const { env: e } = recordingEnv();
    await routeOrder(e, defaultRegistry(), (await loadOrder(env.DB, orderId))!, 1, SIM_ORDERED_AT);
    cj.busyOnce = true;
    expect(await syncTracking(e)).toMatchObject({ errors: 1, updated: 0 });
    expect(await syncTracking({ ...e, CJ_API_KEY: undefined } as unknown as Env)).toMatchObject({ errors: 0, updated: 0 });
    expect(await syncTracking(e)).toMatchObject({ errors: 0, updated: 1 });
  });

  it("keeps a line's vendor status when the workflow cannot be reached, so the next poll tries again", async () => {
    const { orderId } = await seeded("cj", { autoPay: true, limitCents: 5000 });
    const { env: e } = recordingEnv();
    await routeOrder(e, defaultRegistry(), (await loadOrder(env.DB, orderId))!, 1, SIM_ORDERED_AT);
    const broken = { ...e, ORDER_WORKFLOW: { get: async () => ({ sendEvent: async () => { throw new Error("down"); } }) } } as unknown as Env;
    expect(await syncTracking(broken)).toMatchObject({ errors: 1 });
    expect((await lineOf(orderId)).vendor_status).toBeNull();
  });

  it("ignores a report for a closed order", async () => {
    const { orderId } = await seeded("cj", { autoPay: true, limitCents: 5000 }, "refunded");
    const { env: e, sent } = recordingEnv();
    const line = { id: "x", order_id: orderId, order_item_id: "y", vendor_order_ref: "r", status: "placed", vendor_status: null };
    expect(await applyVendorUpdate(e, line, { status: "shipped", trackingNumber: "T1" })).toBe(false);
    expect(sent).toHaveLength(0);
  });
});

describe("BuckyDrop webhook route and the cron job", () => {
  async function placedBuckyOrder() {
    const { orderId } = await seeded("buckydrop", { autoPay: true, limitCents: 5000 });
    const recording = recordingEnv();
    await routeOrder(recording.env, defaultRegistry(), (await loadOrder(env.DB, orderId))!, 1, SIM_ORDERED_AT);
    const ref = (await lineOf(orderId)).vendor_order_ref as string;
    return { orderId, ref, ...recording };
  }
  const SHELL = `<!doctype html><html lang="en"><head><title>Storefront</title></head><body></body></html>`;
  const hit = (request: Request, e: Env) => app.fetch(request, { ...e, ASSETS: { fetch: async () => new Response(SHELL, { headers: { "content-type": "text/html" } }) } } as unknown as Env);

  it("looks up the tracking for a parcel notice and moves the order, and refuses a bad signature", async () => {
    const { orderId, ref, env: e, sent } = await placedBuckyOrder();
    bd.orders.set(ref, "shipped");
    const bad = await hit(await bd.webhook(fill(bucky.webhookParcelShipped, { partnerOrderNo: ref }), { secret: "wrong" }), e);
    expect(bad.status).toBe(400);
    expect(sent).toHaveLength(0);

    const ok = await hit(await bd.webhook(fill(bucky.webhookParcelShipped, { partnerOrderNo: ref })), e);
    expect(ok.status).toBe(200);
    expect(sent.map((s) => s.type)).toEqual(["vendor-confirmed", "shipped"]);
    expect(sent[1]).toMatchObject({ orderId, payload: { carrier: "Demo Post", trackingNumber: "DEMOBD987654321", skus: ["SIM-A"] } });
    // BuckyDrop retries: the same notice again moves nothing.
    expect((await hit(await bd.webhook(fill(bucky.webhookParcelShipped, { partnerOrderNo: ref })), e)).status).toBe(200);
    expect(sent).toHaveLength(2);
  });

  it("answers 200 for an order it does not know, 503 without credentials, and opens a task for a cancellation", async () => {
    const { orderId, ref, env: e } = await placedBuckyOrder();
    expect((await hit(await bd.webhook(fill(bucky.webhookParcelShipped, { partnerOrderNo: "NOT-OURS-1" })), e)).status).toBe(200);
    expect((await hit(await bd.webhook(fill(bucky.webhookOrderCancelled, { partnerOrderNo: ref })), e)).status).toBe(200);
    expect(await tasksOf(orderId, "vendor_order_cancelled")).toHaveLength(1);
    const none = await hit(new Request("https://store.example.test/api/webhooks/buckydrop?appCode=x&timestamp=1&sign=y", { method: "POST", body: "{}" }), { ...e, BUCKYDROP_APP_SECRET: undefined } as unknown as Env);
    expect(none.status).toBe(503);
  });

  it("polls on the cron trigger", async () => {
    expect(typeof (app as unknown as { scheduled: unknown }).scheduled).toBe("function");
    const { ref, env: e, sent } = await placedBuckyOrder();
    bd.orders.set(ref, "ordered");
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    await (app as unknown as { scheduled(c: ScheduledController, e: Env, x: ExecutionContext): Promise<void> }).scheduled({ scheduledTime: Date.now(), cron: "*/30 * * * *", noRetry() {} } as ScheduledController, e, ctx);
    await Promise.all(pending);
    expect(sent.map((s) => s.type)).toEqual(["vendor-confirmed"]);
  });
});

describe("an API vendor's order through the real workflow (OF-02, OF-05)", () => {
  it("waits for the operator's approval, then follows the vendor's reports to delivery", async () => {
    const { orderId } = await seeded("cj", { autoPay: false }, "paid");
    const e = vendorEnv();
    const instance = await introspectWorkflowInstance(env.ORDER_WORKFLOW, orderId);
    onTestFinished(async () => void (await instance[Symbol.asyncDispose]()));
    await instance.modify(async (m) => void (await m.disableSleeps()));
    await env.ORDER_WORKFLOW.create({ id: orderId, params: { orderId, brandSlug: "sim" } });

    const task = await until("the approval task", async () => (await tasksOf(orderId, "approve_vendor_payment"))[0] ?? null);
    expect((await loadOrder(env.DB, orderId))!.status).toBe("awaitingVendor");
    expect(cj.paid()).toBe(0);
    expect((await completeTask(e, task, { action: "approve" }, "ash")).status).toBe(200);
    expect(cj.paid()).toBe(1);

    await syncTracking(e);
    await until("vendor confirmed", async () => (await loadOrder(env.DB, orderId))!.status === "vendorConfirmed");
    const ref = ((await lineOf(orderId)).vendor_order_ref as string);
    cj.setStatus(ref, "SHIPPED");
    await syncTracking(e);
    await until("shipped", async () => (await loadOrder(env.DB, orderId))!.status === "shipped");
    expect(await lineOf(orderId)).toMatchObject({ status: "shipped", tracking_number: "DEMOCJ123456789", carrier: "Demo Post" });
    cj.setStatus(ref, "DELIVERED");
    await syncTracking(e);
    await until("delivered", async () => (await loadOrder(env.DB, orderId))!.status === "delivered");
    const types = (await listEvents(env.DB, orderId)).map((ev) => ev.type);
    expect(types).toEqual(expect.arrayContaining(["operator_task_opened", "vendor_placed", "operator_task_done", "parcel_shipped"]));
  });
});

describe("vendors and offers in the back office (AD-02, OF-05)", () => {
  const call = (path: string, init: RequestInit = {}) =>
    app.fetch(new Request(`http://sim.example.test${path}`, init), { ...env, APP_ENV: "development", ASSETS: { fetch: async () => new Response("") } } as unknown as Env);
  const send = (method: string, path: string, body?: unknown) => call(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

  it("keeps auto-pay off unless asked, saves its limit, and refuses auto-pay with no limit", async () => {
    const plain = await send("POST", "/api/admin/vendors", { id: "plain-vendor", name: "Plain Vendor" });
    expect(plain.status).toBe(201);
    expect(((await (await call("/api/admin/vendors/plain-vendor")).json()) as any).data).toMatchObject({ autoPay: false, autoPayLimitCents: 0, autoPayLimitCurrency: "USD" });

    const bad = await send("POST", "/api/admin/vendors", { id: "bad-vendor", name: "Bad", autoPay: true, autoPayLimitCents: 0 });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as any).issues[0].path).toBe("autoPayLimitCents");

    expect((await send("PUT", "/api/admin/vendors/plain-vendor", { name: "Plain Vendor", autoPay: true, autoPayLimitCents: 2500, autoPayLimitCurrency: "USD" })).status).toBe(200);
    expect(((await (await call("/api/admin/vendors/plain-vendor")).json()) as any).data).toMatchObject({ autoPay: true, autoPayLimitCents: 2500 });
    const list = ((await (await call("/api/admin/vendors")).json()) as any).data as { id: string; autoPay: boolean }[];
    expect(list.find((v) => v.id === "plain-vendor")!.autoPay).toBe(true);
  });

  it("checks a CJ or BuckyDrop offer has the settings its adapter needs", async () => {
    await seedScenario(env, SCENARIOS[0]!, counter++);
    await send("POST", "/api/admin/vendors", { id: "api-vendor", name: "API Vendor" });
    const offer = { vendorId: "api-vendor", variantId: "SIM-A", priority: 0, adapter: "cj", costCents: 500 };
    const noSku = await send("POST", "/api/admin/offers", { ...offer, id: "api-1", adapterConfig: '{"logisticName":"Demo Packet"}' });
    expect(((await noSku.json()) as any).issues.map((i: any) => i.path)).toContain("vendorSku");
    const noConfig = await send("POST", "/api/admin/offers", { ...offer, id: "api-2", vendorSku: "VID-1", adapterConfig: "{}" });
    expect(noConfig.status).toBe(400);
    expect((await send("POST", "/api/admin/offers", { ...offer, id: "api-3", vendorSku: "VID-1", adapterConfig: '{"logisticName":"Demo Packet"}' })).status).toBe(201);
    expect((await send("POST", "/api/admin/offers", { ...offer, id: "api-4", adapter: "buckydrop", vendorSku: "SKU-1", adapterConfig: JSON.stringify(BD_CONFIG) })).status).toBe(201);
    expect((await send("POST", "/api/admin/offers", { ...offer, id: "api-5", adapter: "buckydrop", vendorSku: "SKU-1", adapterConfig: '{"spuCode":"X"}' })).status).toBe(400);
  });
});

void BD_BASE;
