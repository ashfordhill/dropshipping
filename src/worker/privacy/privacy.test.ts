import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CLEANUP_CRON, REDACTED, RETENTION_DAYS } from "../../shared/privacy/retention";
import app from "../index";
import { contentSecurityPolicy } from "../security";
import { applyMigrations } from "../test/migrate";
import { cleanupPersonalData } from "./cleanup";

// Slice 11: the personal data cleanup job, the cron dispatch, the security headers and the checkout limit.

const NOW = new Date("2027-03-01T00:00:00.000Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const one = async (sql: string, ...binds: unknown[]) => (await env.DB.prepare(sql).bind(...binds).first<any>())!;

async function insertOrder(id: string, createdAt: string) {
  await env.DB
    .prepare(
      "INSERT INTO orders (id, number, brand_slug, stripe_session_id, checkout_id, status, email, customer_name, shipping_address, currency, subtotal_cents, shipping_cents, total_cents, created_at) VALUES (?1, ?2, 'demo', ?3, 'c', 'delivered', 'sam@example.test', 'Sam Demo', '{\"line1\":\"1 Test St\"}', 'USD', 3000, 0, 3000, ?4)",
    )
    .bind(id, `SUN-${id}`, `cs_${id}`, createdAt)
    .run();
}
async function insertTask(id: string, status: "open" | "done", resolvedAt: string | null) {
  await env.DB
    .prepare("INSERT INTO operator_tasks (id, order_id, kind, title, detail, status, created_at, resolved_at, resolution) VALUES (?1, 'o', 'assisted_order', 't', '{\"shipTo\":\"1 Test St\"}', ?2, ?3, ?4, '{\"note\":\"x\"}')")
      .bind(id, status, daysAgo(900), resolvedAt)
      .run();
}
async function insertReport(id: string, status: "open" | "resolved", resolvedAt: string | null, photo: string | null) {
  await env.DB
    .prepare("INSERT INTO issue_reports (id, order_id, category, description, photo_file, status, created_at, resolved_at) VALUES (?1, 'o', 'damaged', 'cracked', ?2, ?3, ?4, ?5)")
    .bind(id, photo, status, daysAgo(900), resolvedAt)
    .run();
  if (photo) await env.MEDIA.put(`issues/${id}/${photo}`, new Uint8Array([1, 2, 3]));
}

beforeAll(applyMigrations);
beforeEach(async () => {
  for (const table of ["orders", "operator_tasks", "issue_reports", "contact_messages", "email_outbox"]) await env.DB.prepare(`DELETE FROM ${table}`).run();
});

describe("personal data cleanup", () => {
  it("deletes contact messages past their retention and keeps newer ones", async () => {
    for (const [id, age] of [["old", RETENTION_DAYS.contactMessage + 1], ["new", RETENTION_DAYS.contactMessage - 1]] as const) {
      await env.DB.prepare("INSERT INTO contact_messages (id, brand_slug, name, email, message, created_at) VALUES (?1, 'demo', 'n', 'e@example.test', 'hello there', ?2)").bind(id, daysAgo(age)).run();
    }
    const summary = await cleanupPersonalData(env, NOW);
    expect(summary.contactMessages).toBe(1);
    expect((await env.DB.prepare("SELECT id FROM contact_messages").all<any>()).results.map((r) => r.id)).toEqual(["new"]);
  });

  it("deletes a settled report and its private photo, and leaves open or recent reports alone", async () => {
    await insertReport("old-photo", "resolved", daysAgo(RETENTION_DAYS.issueReport + 1), "photo.png");
    await insertReport("old-open", "open", null, "photo.png");
    await insertReport("recent", "resolved", daysAgo(5), "photo.png");
    const summary = await cleanupPersonalData(env, NOW);
    expect(summary).toMatchObject({ issueReports: 1, issuePhotos: 1 });
    expect(await env.MEDIA.head("issues/old-photo/photo.png")).toBeNull();
    expect(await env.MEDIA.head("issues/old-open/photo.png")).not.toBeNull();
    expect(await env.MEDIA.head("issues/recent/photo.png")).not.toBeNull();
    expect((await env.DB.prepare("SELECT id FROM issue_reports ORDER BY id").all<any>()).results.map((r) => r.id)).toEqual(["old-open", "recent"]);
  });

  it("blanks the customer details in finished tasks only", async () => {
    await insertTask("done-old", "done", daysAgo(RETENTION_DAYS.finishedTask + 1));
    await insertTask("done-new", "done", daysAgo(3));
    await insertTask("open-old", "open", null);
    expect((await cleanupPersonalData(env, NOW)).finishedTasks).toBe(1);
    expect((await one("SELECT detail, resolution FROM operator_tasks WHERE id = 'done-old'"))).toEqual({ detail: "{}", resolution: "{}" });
    expect((await one("SELECT detail FROM operator_tasks WHERE id = 'done-new'")).detail).toContain("1 Test St");
    expect((await one("SELECT detail FROM operator_tasks WHERE id = 'open-old'")).detail).toContain("1 Test St");
  });

  it("anonymises an old order's name, email and address but keeps its items and totals, and does so once", async () => {
    await insertOrder("old", daysAgo(RETENTION_DAYS.orderPersonalData + 1));
    await insertOrder("new", daysAgo(10));
    expect((await cleanupPersonalData(env, NOW)).orders).toBe(1);
    expect(await one("SELECT email, customer_name, shipping_address, total_cents FROM orders WHERE id = 'old'")).toEqual({ email: REDACTED, customer_name: REDACTED, shipping_address: "{}", total_cents: 3000 });
    expect((await one("SELECT email FROM orders WHERE id = 'new'")).email).toBe("sam@example.test");
    expect((await cleanupPersonalData(env, NOW)).orders).toBe(0);
  });

  it("clears old development outbox emails", async () => {
    for (const [id, age] of [["a", RETENTION_DAYS.devOutbox + 1], ["b", 1]] as const) {
      await env.DB.prepare("INSERT INTO email_outbox (id, brand_slug, to_address, from_name, subject, body_text, body_html, created_at) VALUES (?1, 'demo', 'x@example.test', 'F', 's', 't', 'h', ?2)").bind(id, daysAgo(age)).run();
    }
    expect((await cleanupPersonalData(env, NOW)).outboxEmails).toBe(1);
  });

  it("runs from the daily cron trigger, and the 30-minute trigger does not run it", async () => {
    await insertOrder("old", daysAgo(RETENTION_DAYS.orderPersonalData + 100));
    const waits: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    const scheduled = (app as unknown as { scheduled(c: ScheduledController, e: Env, x: ExecutionContext): Promise<void> }).scheduled;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await scheduled({ cron: "*/30 * * * *", scheduledTime: Date.now(), noRetry() {} } as ScheduledController, env, ctx);
    await Promise.all(waits);
    expect((await one("SELECT email FROM orders WHERE id = 'old'")).email).toBe("sam@example.test");
    await scheduled({ cron: CLEANUP_CRON, scheduledTime: Date.now(), noRetry() {} } as ScheduledController, env, ctx);
    await Promise.all(waits);
    expect(log).toHaveBeenCalledWith("personal data cleanup", expect.objectContaining({ orders: 1 }));
    expect((await one("SELECT email FROM orders WHERE id = 'old'")).email).toBe(REDACTED);
    log.mockRestore();
  });
});

describe("security headers", () => {
  const page = `<!doctype html><html><head><title>S</title></head><body></body></html>`;
  const assets = (type: string, body = page) => ({ fetch: async () => new Response(body, { headers: { "content-type": type } }) }) as unknown as Fetcher;

  it("puts the content security policy and the other headers on a page", async () => {
    const response = await app.fetch(new Request("http://sim.example.test/"), { ...env, ASSETS: assets("text/html") });
    const csp = response.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("strict-transport-security")).toContain("max-age=");
  });

  it("puts the headers on API answers too, but no page policy on JSON", async () => {
    const response = await app.fetch(new Request("http://sim.example.test/api/health"), env);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.has("content-security-policy")).toBe(false);
  });

  it("keeps a policy a route set itself (the media route's sandbox)", async () => {
    const response = await app.fetch(new Request("http://sim.example.test/x.svg"), { ...env, ASSETS: { fetch: async () => new Response("<svg/>", { headers: { "content-type": "text/html", "content-security-policy": "sandbox" } }) } as unknown as Fetcher });
    expect(response.headers.get("content-security-policy")).toBe("sandbox");
  });

  it("allows only this site and the services the store uses, with no inline script in a build", () => {
    const csp = contentSecurityPolicy();
    const directive = (name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";
    expect(directive("script-src")).toBe("script-src 'self' https://challenges.cloudflare.com https://js.stripe.com");
    expect(directive("script-src")).not.toContain("unsafe-inline");
    expect(directive("script-src")).not.toContain("unsafe-eval");
    expect(directive("connect-src")).toBe("connect-src 'self' https://api.stripe.com");
    expect(directive("frame-src")).toContain("https://challenges.cloudflare.com");
    expect(directive("form-action")).toContain("https://checkout.stripe.com");
    expect(directive("object-src")).toBe("object-src 'none'");
    expect(contentSecurityPolicy({ devServer: true })).toContain("'unsafe-inline'");
  });
});

describe("checkout rate limit", () => {
  it("answers 429 once a client creates too many sessions in a minute, and 503 without the binding", async () => {
    const send = (over: Record<string, unknown> = {}, ip = "10.77.0.1") =>
      app.fetch(new Request("http://sim.example.test/api/checkout", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip }, body: "{}" }), { ...env, ...over } as unknown as Env);
    const statuses: number[] = [];
    for (let i = 0; i < 32; i++) statuses.push((await send()).status);
    expect(statuses.slice(0, 30).every((s) => s !== 429)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
    expect((await send({}, "10.77.0.2")).status).not.toBe(429);
    expect((await send({ CHECKOUT_LIMITER: undefined }, "10.77.0.3")).status).toBe(503);
  });
});
