import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearBrandCache } from "../brand/resolve";
import { SCENARIOS } from "../fulfillment/scenarios";
import app from "../index";
import { listEvents, recordEvent } from "../orders/events";
import { stripeForWebhooks } from "../payments/stripe";
import { seedScenario } from "../simulator/run";
import { applyMigrations } from "../test/migrate";

// Slice 10: after-purchase support. A customer's problem report ends in a refund, a partial refund or a
// reshipment; a Stripe dispute opens a task with the evidence; the contact form is protected by Turnstile.

const SHELL = `<!doctype html><html lang="en"><head><title>Storefront</title></head><body></body></html>`;
const assets = { fetch: async () => new Response(SHELL, { headers: { "content-type": "text/html" } }) } as unknown as Fetcher;
const HOST = "http://sim.example.test";
const STRIPE_BASE = "http://stripe.stand-in.test:12111";
const TURNSTILE_BASE = "http://turnstile.stand-in.test:12301";
const WEBHOOK_SECRET = "whsec_support_test";

let ipCounter = 1;
const nextIp = () => `10.9.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
const call = (path: string, init: RequestInit = {}, over: Record<string, unknown> = {}) => {
  const headers = new Headers(init.headers);
  if (!headers.has("cf-connecting-ip")) headers.set("cf-connecting-ip", nextIp());
  return app.fetch(new Request(`${HOST}${path}`, { ...init, headers }), { ...env, ASSETS: assets, ...over } as unknown as Env);
};
const json = async (response: Response) => (await response.json()) as any;
const postJson = (path: string, body: unknown, over: Record<string, unknown> = {}) => call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, over);
const admin = (path: string, init: RequestInit = {}, over: Record<string, unknown> = {}) => call(`/api/admin${path}`, init, { APP_ENV: "development", ...over });
const complete = (taskId: string, body: unknown, over: Record<string, unknown> = {}) => admin(`/tasks/${taskId}/complete`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, over);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

function issueForm(order: { number: string }, overrides: Record<string, string> = {}, photo?: File | null) {
  const form = new FormData();
  const fields = { orderNumber: order.number, email: "sam@example.test", category: "damaged", description: "The spinner arrived with a cracked arm.", ...overrides };
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  if (photo) form.set("photo", photo);
  return form;
}
const report = (form: FormData) => call("/api/support/issue", { method: "POST", body: form });

let index = 800;
async function shippedOrder(status: "shipped" | "delivered" | "paid" = "shipped") {
  const seeded = await seedScenario(env, SCENARIOS[0]!, index++);
  await env.DB.prepare("UPDATE orders SET status = ?2 WHERE id = ?1").bind(seeded.orderId, status === "delivered" ? "shipped" : status).run();
  if (status === "delivered") await recordEvent(env.DB, { orderId: seeded.orderId, key: "delivered", type: "status_changed", from: "shipped", to: "delivered", at: "2026-02-10T12:00:00.000Z" });
  return seeded;
}
const outbox = async (to = "sam@example.test") => (await env.DB.prepare("SELECT subject, body_text AS text FROM email_outbox WHERE to_address = ?1 ORDER BY created_at, rowid").bind(to).all<{ subject: string; text: string }>()).results;
const one = async <T = any>(sql: string, ...binds: unknown[]) => (await env.DB.prepare(sql).bind(...binds).first<T>()) as T;

beforeAll(applyMigrations);
beforeEach(async () => {
  clearBrandCache();
  for (const table of ["email_outbox", "issue_reports", "contact_messages", "operator_tasks"]) await env.DB.prepare(`DELETE FROM ${table}`).run();
});
afterEach(() => vi.unstubAllGlobals());

describe("reporting a problem from the status page", () => {
  it("opens one task with the photo, tells the customer, and the operator can see the photo", async () => {
    const order = await shippedOrder();
    const response = await report(issueForm(order, {}, new File([PNG], "my phone photo.png", { type: "image/png" })));
    expect(response.status).toBe(201);
    const { id } = await json(response);

    const issue = await one("SELECT * FROM issue_reports WHERE id = ?1", id);
    expect(issue).toMatchObject({ order_id: order.orderId, category: "damaged", status: "open", photo_file: "photo.png" });
    expect(await env.MEDIA.head(`issues/${id}/photo.png`)).not.toBeNull();

    const task = await one("SELECT * FROM operator_tasks WHERE order_id = ?1", order.orderId);
    expect(task).toMatchObject({ kind: "customer_issue", status: "open" });
    expect(JSON.parse(task.detail)).toMatchObject({ issueId: id, category: "damaged", photoUrl: `/api/admin/media/issues/${id}/photo.png`, orderTotalCents: expect.any(Number) });

    const events = await listEvents(env.DB, order.orderId);
    expect(events.find((e) => e.type === "issue_reported")).toMatchObject({ actorKind: "customer", detail: { issueId: id, hasPhoto: true } });
    expect((await outbox()).map((m) => m.subject)).toContain(`We have your report about order ${order.number}`);

    // The photo is private: the back office reads it; the public media route does not serve it.
    const shown = await admin(`/media/issues/${id}/photo.png`);
    expect(shown.status).toBe(200);
    expect(shown.headers.get("content-type")).toBe("image/png");
    expect(shown.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await call(`/api/media/issues/${id}/photo.png`)).status).toBe(404);
    // No Access token and no development bypass: closed.
    expect((await call(`/api/admin/media/issues/${id}/photo.png`)).status).not.toBe(200);
  });

  it("works without a photo, and the customer's timeline says so", async () => {
    const order = await shippedOrder();
    expect((await report(issueForm(order, { category: "not_arrived" }))).status).toBe(201);
    expect((await one("SELECT photo_file FROM issue_reports")).photo_file).toBeNull();
    const lookup = await json(await postJson("/api/orders/lookup", { orderNumber: order.number, email: "sam@example.test" }));
    expect(lookup.timeline.map((t: any) => t.text)).toContain("You reported a problem. We are looking into it");
  });

  it("answers 404 for a wrong email, a wrong number and another brand's order alike, and creates nothing", async () => {
    const order = await shippedOrder();
    const wrongEmail = await report(issueForm(order, { email: "someone.else@example.test" }));
    const wrongNumber = await report(issueForm(order, { orderNumber: "SIM-0" }));
    expect([wrongEmail.status, wrongNumber.status]).toEqual([404, 404]);
    expect(await json(wrongEmail)).toEqual(await json(wrongNumber));
    const other = await call("/api/support/issue?brand=demo-alt", { method: "POST", body: issueForm(order) });
    expect(other.status).toBe(404);
    expect((await one("SELECT COUNT(*) AS n FROM issue_reports")).n).toBe(0);
  });

  it("is only for orders that have shipped", async () => {
    const order = await shippedOrder("paid");
    const response = await report(issueForm(order));
    expect(response.status).toBe(409);
    expect((await json(response)).error).toBe("not_allowed");
    expect((await one("SELECT COUNT(*) AS n FROM operator_tasks")).n).toBe(0);
  });

  it("checks the text, the photo's real type and its size", async () => {
    const order = await shippedOrder();
    expect((await report(issueForm(order, { description: "short" }))).status).toBe(400);
    expect((await report(issueForm(order, { category: "nonsense" }))).status).toBe(400);
    // The name and declared type say PNG; the bytes are an SVG, which can carry script. Refused.
    const svg = await report(issueForm(order, {}, new File([SVG], "photo.png", { type: "image/png" })));
    expect(svg.status).toBe(415);
    expect((await report(issueForm(order, {}, new File([new TextEncoder().encode("not an image at all")], "x.jpg", { type: "image/jpeg" })))).status).toBe(415);
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(PNG);
    expect((await report(issueForm(order, {}, new File([big], "big.png", { type: "image/png" })))).status).toBe(413);
    expect((await one("SELECT COUNT(*) AS n FROM issue_reports")).n).toBe(0);
  });

  it("allows one open report at a time and three in all", async () => {
    const order = await shippedOrder();
    expect((await report(issueForm(order))).status).toBe(201);
    const again = await report(issueForm(order));
    expect(again.status).toBe(409);
    expect((await json(again)).error).toBe("already_open");
    await env.DB.prepare("UPDATE issue_reports SET status = 'resolved'").run();
    expect((await report(issueForm(order))).status).toBe(201);
    await env.DB.prepare("UPDATE issue_reports SET status = 'resolved'").run();
    expect((await report(issueForm(order))).status).toBe(201);
    await env.DB.prepare("UPDATE issue_reports SET status = 'resolved'").run();
    const fourth = await report(issueForm(order));
    expect(fourth.status).toBe(409);
    expect((await json(fourth)).error).toBe("too_many");
  });

  it("is rate-limited with the order lookup", async () => {
    const order = await shippedOrder();
    const ip = nextIp();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await call("/api/support/issue", { method: "POST", body: issueForm(order, { email: "nobody@example.test" }), headers: { "cf-connecting-ip": ip } })).status);
    expect(statuses.slice(0, 10).every((s) => s === 404)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe("the operator settles a report (AD-02)", () => {
  async function open(status: "shipped" | "delivered" = "shipped") {
    const order = await shippedOrder(status);
    const { id } = await json(await report(issueForm(order)));
    const task = await one("SELECT id FROM operator_tasks WHERE order_id = ?1 AND kind = 'customer_issue'", order.orderId);
    return { ...order, issueId: id as string, taskId: task.id as string };
  }
  const total = async (orderId: string) => (await one("SELECT total_cents AS n FROM orders WHERE id = ?1", orderId)).n as number;

  it("refunds the whole order: one refund, the customer emailed, the task and report closed, the order's state untouched", async () => {
    const order = await open("delivered");
    const response = await complete(order.taskId, { action: "refund", note: "arm cracked" });
    expect(response.status).toBe(200);
    const refund = (await listEvents(env.DB, order.orderId)).find((e) => e.type === "refund_issued")!;
    expect(refund).toMatchObject({ actorKind: "operator", actorId: "dev@localhost", detail: { amountCents: await total(order.orderId), reason: "issue", partial: false, issueId: order.issueId } });
    expect(await one("SELECT status, outcome FROM issue_reports WHERE id = ?1", order.issueId)).toEqual({ status: "resolved", outcome: "refund" });
    expect((await one("SELECT status, resolved_by FROM operator_tasks WHERE id = ?1", order.taskId))).toMatchObject({ status: "done", resolved_by: "dev@localhost" });
    // OF-01: there is no refund edge after shipping, so the order stays delivered.
    expect((await one("SELECT status FROM orders WHERE id = ?1", order.orderId)).status).toBe("delivered");
    const mail = (await outbox()).find((m) => m.subject.startsWith("Refund for"))!;
    expect(mail.text).toMatch(/problem with order/);
    const lookup = await json(await postJson("/api/orders/lookup", { orderNumber: order.number, email: "sam@example.test" }));
    expect(lookup.timeline.map((t: any) => t.text).join("\n")).toMatch(/Refunded \$/);
    // A second press changes nothing.
    expect((await complete(order.taskId, { action: "refund" })).status).toBe(409);
    expect((await listEvents(env.DB, order.orderId)).filter((e) => e.type === "refund_issued")).toHaveLength(1);
  });

  it("refunds part, then the rest, and never more than was paid", async () => {
    const first = await open();
    const paid = await total(first.orderId);
    expect(paid).toBeGreaterThan(500);
    expect((await complete(first.taskId, { action: "partial_refund", amountCents: paid + 1 })).status).toBe(409);
    expect((await complete(first.taskId, { action: "partial_refund", amountCents: 0 })).status).toBe(400);
    expect((await complete(first.taskId, { action: "partial_refund", amountCents: 5.5 })).status).toBe(400);
    expect((await one("SELECT status FROM operator_tasks WHERE id = ?1", first.taskId)).status).toBe("open");

    expect((await complete(first.taskId, { action: "partial_refund", amountCents: 500 })).status).toBe(200);
    expect((await listEvents(env.DB, first.orderId)).find((e) => e.type === "refund_issued")!.detail).toMatchObject({ amountCents: 500, partial: true });
    expect((await one("SELECT outcome FROM issue_reports WHERE id = ?1", first.issueId)).outcome).toBe("partial_refund");

    // A second report on the same order: a "full" refund now returns only what is left.
    const { id } = await json(await report(issueForm(first, { description: "Now the box is missing a piece too." })));
    const second = await one("SELECT id FROM operator_tasks WHERE detail LIKE ?1", `%${id}%`);
    expect((await complete(second.id, { action: "refund" })).status).toBe(200);
    const refunds = (await listEvents(env.DB, first.orderId)).filter((e) => e.type === "refund_issued");
    expect(refunds.map((r) => r.detail.amountCents)).toEqual([500, paid - 500]);
    const { id: third } = await json(await report(issueForm(first, { description: "Asking again after the full refund." })));
    const last = await one("SELECT id FROM operator_tasks WHERE detail LIKE ?1", `%${third}%`);
    const none = await complete(last.id, { action: "refund" });
    expect(none.status).toBe(409);
    expect((await json(none)).error).toBe("nothing_to_refund");
  });

  it("refunds through Stripe at the configured base URL, for the amount, with a key per report", async () => {
    const calls: { url: string; key: string | null; body: string }[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith(STRIPE_BASE)) throw new Error(`unexpected outside request: ${url}`);
      calls.push({ url, key: new Headers(init?.headers).get("idempotency-key"), body: String(init?.body ?? "") });
      return new Response(JSON.stringify({ id: "re_issue_1", object: "refund", status: "succeeded" }), { headers: { "content-type": "application/json" } });
    });
    const over = { PAYMENTS_MODE: "stripe", STRIPE_SECRET_KEY: "sk_test_placeholder", STRIPE_API_BASE: STRIPE_BASE };
    const order = await open();
    expect((await complete(order.taskId, { action: "partial_refund", amountCents: 725 }, over)).status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toMatch(/\/v1\/refunds$/);
    expect(calls[0]!.key).toBe(`refund-issue-${order.issueId}`);
    expect(new URLSearchParams(calls[0]!.body).get("amount")).toBe("725");
    expect(new URLSearchParams(calls[0]!.body).get("payment_intent")).toBe(`pi_fake_${order.orderId}`);
    expect((await listEvents(env.DB, order.orderId)).find((e) => e.type === "refund_issued")!.detail.reference).toBe("re_issue_1");
  });

  it("leaves everything open when Stripe refuses, and a retry after a half-finished attempt does not refund twice", async () => {
    let stripeUp = false;
    let refunds = 0;
    vi.stubGlobal("fetch", async () => {
      if (!stripeUp) return new Response(JSON.stringify({ error: { message: "nope" } }), { status: 500, headers: { "content-type": "application/json" } });
      refunds++;
      return new Response(JSON.stringify({ id: "re_issue_2", object: "refund" }), { headers: { "content-type": "application/json" } });
    });
    const over = { PAYMENTS_MODE: "stripe", STRIPE_SECRET_KEY: "sk_test_placeholder", STRIPE_API_BASE: STRIPE_BASE };
    const order = await open();
    const failed = await complete(order.taskId, { action: "refund" }, over);
    expect(failed.status).toBe(502);
    expect((await listEvents(env.DB, order.orderId)).some((e) => e.type === "refund_issued")).toBe(false);
    expect((await one("SELECT status FROM operator_tasks WHERE id = ?1", order.taskId)).status).toBe("open");

    // The refund was made but closing the task failed: the event is there. Submitting again finishes the job without a second refund.
    stripeUp = true;
    expect((await complete(order.taskId, { action: "refund" }, over)).status).toBe(200);
    expect(refunds).toBe(1);
    await env.DB.prepare("UPDATE operator_tasks SET status = 'open', resolved_at = NULL WHERE id = ?1").bind(order.taskId).run();
    await env.DB.prepare("UPDATE issue_reports SET status = 'open' WHERE id = ?1").bind(order.issueId).run();
    expect((await complete(order.taskId, { action: "refund" }, over)).status).toBe(200);
    expect(refunds).toBe(1);
    expect((await listEvents(env.DB, order.orderId)).filter((e) => e.type === "refund_issued")).toHaveLength(1);
  });

  it("records a reshipment with its tracking: the customer is emailed and sees the replacement", async () => {
    const order = await open();
    expect((await complete(order.taskId, { action: "reship", note: "vendor will resend" })).status).toBe(200);
    expect((await outbox()).some((m) => m.subject === `A replacement for your Sunny Demo Co. order ${order.number}`)).toBe(true);
    expect((await one("SELECT outcome FROM issue_reports WHERE id = ?1", order.issueId)).outcome).toBe("reship");

    const second = await json(await report(issueForm(order, { description: "The replacement also had a scratch." })));
    const task = await one("SELECT id FROM operator_tasks WHERE detail LIKE ?1", `%${second.id}%`);
    expect((await complete(task.id, { action: "reship", carrier: "Demo Post", trackingNumber: "DP-REPLACE-1" })).status).toBe(200);
    const lookup = await json(await postJson("/api/orders/lookup", { orderNumber: order.number, email: "sam@example.test" }));
    expect(lookup.tracking).toContainEqual({ carrier: "Demo Post", number: "DP-REPLACE-1", note: "Replacement" });
    expect((await outbox()).find((m) => m.text.includes("DP-REPLACE-1"))).toBeTruthy();
    expect((await listEvents(env.DB, order.orderId)).filter((e) => e.type === "reshipment_ordered")).toHaveLength(2);
    // A refund event was never written.
    expect((await listEvents(env.DB, order.orderId)).some((e) => e.type === "refund_issued")).toBe(false);
  });

  it("declines a report: the customer is told, nothing is refunded", async () => {
    const order = await open();
    expect((await complete(order.taskId, { action: "decline", note: "photo shows normal wear" })).status).toBe(200);
    expect((await listEvents(env.DB, order.orderId)).some((e) => e.type === "refund_issued")).toBe(false);
    const mail = (await outbox()).find((m) => m.subject.startsWith("About your report"))!;
    // The operator's note is internal.
    expect(mail.text).not.toContain("normal wear");
    expect((await one("SELECT outcome FROM issue_reports WHERE id = ?1", order.issueId)).outcome).toBe("decline");
  });

  it("asks for a real choice", async () => {
    const order = await open();
    expect((await complete(order.taskId, {})).status).toBe(400);
    expect((await complete(order.taskId, { action: "dismiss" })).status).toBe(400);
    expect((await complete(order.taskId, { action: "reship", carrier: "x".repeat(200) })).status).toBe(400);
  });
});

describe("a Stripe dispute (CP-03)", () => {
  const stripeEnv = { PAYMENTS_MODE: "stripe", STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET };
  function disputeEvent(id: string, paymentIntent: string | null, over: Record<string, unknown> = {}) {
    return { id: `evt_${id}`, object: "event", type: "charge.dispute.created", data: { object: { id, object: "dispute", amount: 1499, currency: "usd", reason: "product_not_received", status: "needs_response", payment_intent: paymentIntent, evidence_details: { due_by: 1_795_000_000 }, ...over } } };
  }
  async function deliver(event: unknown, options: { signed?: boolean; over?: Record<string, unknown> } = {}) {
    const payload = JSON.stringify(event);
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (options.signed !== false) headers["stripe-signature"] = await stripeForWebhooks().webhooks.generateTestHeaderStringAsync({ payload, secret: WEBHOOK_SECRET, cryptoProvider: undefined as never });
    return call("/api/webhooks/stripe", { method: "POST", headers, body: payload }, { ...stripeEnv, ...options.over });
  }

  it("opens one task with the evidence bundle: tracking, delivery date and the emails sent", async () => {
    const order = await shippedOrder();
    await env.DB
      .prepare("INSERT INTO fulfillments (id, order_id, order_item_id, vendor_offer_id, status, vendor_order_ref, cost_cents, currency, tracking_number, carrier, placed_at, shipped_at) SELECT 'f-dispute', ?1, id, 'o', 'shipped', 'V-1', 600, 'USD', 'DP-123456', 'Demo Post', '2026-02-01T00:00:00.000Z', '2026-02-03T00:00:00.000Z' FROM order_items WHERE order_id = ?1 LIMIT 1")
      .bind(order.orderId)
      .run();
    await recordEvent(env.DB, { orderId: order.orderId, key: "email:confirmation", type: "email_sent", at: "2026-02-01T00:00:01.000Z", detail: { template: "confirmation", subject: `Your Sunny Demo Co. order ${order.number}` } });
    await recordEvent(env.DB, { orderId: order.orderId, key: "email:shipped", type: "email_sent", at: "2026-02-03T00:00:01.000Z", detail: { template: "shipped", subject: `Your Sunny Demo Co. order ${order.number} has shipped` } });
    await recordEvent(env.DB, { orderId: order.orderId, key: "delivered", type: "status_changed", from: "shipped", to: "delivered", at: "2026-02-10T12:00:00.000Z" });

    const event = disputeEvent("dp_1", `pi_fake_${order.orderId}`);
    const response = await deliver(event);
    expect(response.status).toBe(200);
    expect((await json(response)).result).toBe("dispute_task");

    const task = await one("SELECT * FROM operator_tasks WHERE order_id = ?1 AND kind = 'dispute'", order.orderId);
    expect(task.status).toBe("open");
    expect(task.title).toContain(`Dispute on ${order.number}: product not received`);
    const detail = JSON.parse(task.detail);
    expect(detail).toMatchObject({ disputeId: "dp_1", reason: "product not received", amountCents: 1499, currency: "USD", evidence: { deliveredAt: "2026-02-10T12:00:00.000Z", parcels: [{ carrier: "Demo Post", trackingNumber: "DP-123456" }] } });
    expect(detail.evidence.emailsSent.map((e: any) => e.subject)).toEqual([`Your Sunny Demo Co. order ${order.number}`, `Your Sunny Demo Co. order ${order.number} has shipped`]);
    expect(detail.evidenceText).toContain("Tracking: Demo Post DP-123456");
    expect(detail.evidenceText).toContain("Delivered: 2026-02-10");
    expect(detail.evidenceText).toContain(`Your Sunny Demo Co. order ${order.number} has shipped`);
    expect(detail.evidenceText).toContain("Springfield");
    expect(detail.dueBy).toBe(new Date(1_795_000_000 * 1000).toISOString());

    // Stripe sends an event again: still one task and one event row for it.
    expect((await json(await deliver(event))).result).toBe("duplicate");
    // A different event for the same dispute (a retry with a new event id) does not open a second task either.
    expect((await deliver({ ...event, id: "evt_dp_1_again" })).status).toBe(200);
    expect((await one("SELECT COUNT(*) AS n FROM operator_tasks WHERE kind = 'dispute'")).n).toBe(1);
    expect((await listEvents(env.DB, order.orderId)).filter((e) => e.type === "dispute_opened")).toHaveLength(1);
    // The customer never sees a dispute on their status page.
    const lookup = await json(await postJson("/api/orders/lookup", { orderNumber: order.number, email: "sam@example.test" }));
    expect(JSON.stringify(lookup)).not.toMatch(/dispute/i);
  });

  it("the operator closes it after submitting the evidence in Stripe", async () => {
    const order = await shippedOrder();
    await deliver(disputeEvent("dp_close", `pi_fake_${order.orderId}`));
    const task = await one("SELECT id FROM operator_tasks WHERE kind = 'dispute' AND order_id = ?1", order.orderId);
    expect((await complete(task.id, { note: "submitted in the dashboard" })).status).toBe(200);
    expect(await one("SELECT status, resolution FROM operator_tasks WHERE id = ?1", task.id)).toMatchObject({ status: "done" });
    expect((await complete(task.id, {})).status).toBe(409);
  });

  it("tells the operator by email and webhook, with no customer details in the webhook", async () => {
    const posts: { url: string; body: any }[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      posts.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return new Response("ok");
    });
    const order = await shippedOrder();
    await deliver(disputeEvent("dp_notice", `pi_fake_${order.orderId}`), { over: { OPERATOR_EMAIL: "operator@example.test", OPERATOR_WEBHOOK_URL: "http://hooks.stand-in.test/x" } });
    expect((await outbox("operator@example.test"))[0]!.subject).toContain("Dispute on");
    expect(posts).toHaveLength(1);
    expect(JSON.stringify(posts[0]!.body)).not.toContain("sam@example.test");
  });

  it("ignores a dispute for a payment with no order here, and rejects a bad signature or shape", async () => {
    const unknown = await deliver(disputeEvent("dp_unknown", "pi_not_ours"));
    expect(unknown.status).toBe(200);
    expect((await json(unknown)).result).toBe("unknown_payment");
    expect((await deliver(disputeEvent("dp_nopi", null))).status).toBe(200);
    expect((await one("SELECT COUNT(*) AS n FROM operator_tasks")).n).toBe(0);
    expect((await deliver(disputeEvent("dp_unsigned", "pi_x"), { signed: false })).status).toBe(400);
    expect((await deliver({ id: "evt_bad", type: "charge.dispute.created", data: { object: { nothing: true } } })).status).toBe(400);
  });
});

describe("the contact form and Turnstile", () => {
  const message = { name: "Sam Shopper", email: "Sam@Example.test", message: "Where can I find the care instructions?", orderNumber: "sim-1001" };
  const turnstile = (answer: (secret: string, token: string) => unknown, seen: { body: URLSearchParams }[] = []) =>
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.startsWith(TURNSTILE_BASE)) throw new Error(`unexpected outside request: ${url}`);
      expect(url).toBe(`${TURNSTILE_BASE}/turnstile/v0/siteverify`);
      const body = new URLSearchParams(String(init?.body));
      seen.push({ body });
      const result = answer(body.get("secret") ?? "", body.get("response") ?? "");
      if (result === "down") return new Response("bad gateway", { status: 502 });
      return new Response(JSON.stringify(result), { headers: { "content-type": "application/json" } });
    });
  const protectedEnv = { TURNSTILE_SECRET_KEY: "ts-secret-demo", TURNSTILE_SITE_KEY: "ts-site-demo", TURNSTILE_API_BASE: TURNSTILE_BASE };

  it("publishes the site key for the widget, or none", async () => {
    expect(await json(await call("/api/support/contact/config", {}, protectedEnv))).toEqual({ siteKey: "ts-site-demo" });
    expect(await json(await call("/api/support/contact/config", {}, { TURNSTILE_SITE_KEY: undefined }))).toEqual({ siteKey: null });
  });

  it("stores the message only after Cloudflare says the challenge passed", async () => {
    const seen: { body: URLSearchParams }[] = [];
    turnstile((_secret, token) => ({ success: token === "good-token" }), seen);
    const ok = await postJson("/api/support/contact", { ...message, turnstileToken: "good-token" }, protectedEnv);
    expect(ok.status).toBe(201);
    expect(seen[0]!.body.get("secret")).toBe("ts-secret-demo");
    expect(seen[0]!.body.get("response")).toBe("good-token");
    expect(await one("SELECT brand_slug, name, email, order_number, message FROM contact_messages")).toEqual({ brand_slug: "sim", name: "Sam Shopper", email: "sam@example.test", order_number: "SIM-1001", message: message.message });

    const bad = await postJson("/api/support/contact", { ...message, turnstileToken: "forged" }, protectedEnv);
    expect(bad.status).toBe(400);
    expect((await json(bad)).error).toBe("challenge_failed");
    const missing = await postJson("/api/support/contact", message, protectedEnv);
    expect(missing.status).toBe(400);
    expect(seen).toHaveLength(2); // a missing token is refused without asking Cloudflare
    expect((await one("SELECT COUNT(*) AS n FROM contact_messages")).n).toBe(1);
  });

  it("refuses rather than accept a message it cannot check", async () => {
    turnstile(() => "down");
    expect((await postJson("/api/support/contact", { ...message, turnstileToken: "t" }, protectedEnv)).status).toBe(503);
    // Production with no secret: closed.
    expect((await postJson("/api/support/contact", message, { APP_ENV: "production", TURNSTILE_SECRET_KEY: undefined })).status).toBe(503);
    expect((await one("SELECT COUNT(*) AS n FROM contact_messages")).n).toBe(0);
  });

  it("goes without a challenge only in local and test runs", async () => {
    expect((await postJson("/api/support/contact", message, { TURNSTILE_SECRET_KEY: undefined })).status).toBe(201);
    expect((await postJson("/api/support/contact", message, { APP_ENV: "development", TURNSTILE_SECRET_KEY: undefined })).status).toBe(201);
  });

  it("checks the fields", async () => {
    for (const bad of [{ ...message, name: "" }, { ...message, email: "not-an-email" }, { ...message, message: "hi" }]) {
      expect((await postJson("/api/support/contact", bad, { TURNSTILE_SECRET_KEY: undefined })).status).toBe(400);
    }
    expect((await call("/api/support/contact", { method: "POST", body: "not json" }, { TURNSTILE_SECRET_KEY: undefined })).status).toBe(400);
  });

  it("tells the operator, keeps customer details out of the webhook, and lists the message in the admin", async () => {
    const posts: any[] = [];
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      posts.push(JSON.parse(String(init?.body)));
      return new Response("ok");
    });
    const over = { TURNSTILE_SECRET_KEY: undefined, OPERATOR_EMAIL: "operator@example.test", OPERATOR_WEBHOOK_URL: "http://hooks.stand-in.test/x" };
    expect((await postJson("/api/support/contact", message, over)).status).toBe(201);
    const mail = (await outbox("operator@example.test"))[0]!;
    expect(mail.text).toContain("Where can I find the care instructions?");
    expect(mail.text).toContain("sam@example.test");
    expect(JSON.stringify(posts)).not.toContain("sam@example.test");
    expect(JSON.stringify(posts)).not.toContain("care instructions");

    const list = await json(await admin("/messages"));
    expect(list.total).toBe(1);
    expect(list.data[0]).toMatchObject({ name: "Sam Shopper", orderNumber: "SIM-1001" });
    expect((await json(await admin(`/messages/${list.data[0].id}`))).data.message).toBe(message.message);
    expect((await admin("/messages/nope")).status).toBe(404);
    expect((await json(await admin(`/messages?filter=${encodeURIComponent(JSON.stringify({ q: "care" }))}`))).total).toBe(1);
    expect((await json(await admin(`/messages?filter=${encodeURIComponent(JSON.stringify({ q: "zzz" }))}`))).total).toBe(0);
    // Closed without the development bypass or an Access token.
    expect((await call("/api/admin/messages")).status).not.toBe(200);
  });

  it("is rate-limited with the order lookup", async () => {
    const ip = nextIp();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await call("/api/support/contact", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip }, body: JSON.stringify({ ...message, name: "" }) }, { TURNSTILE_SECRET_KEY: undefined })).status);
    expect(statuses.at(-1)).toBe(429);
  });
});
