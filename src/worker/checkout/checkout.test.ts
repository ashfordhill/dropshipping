import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import brandsMigration from "../../../migrations/0001_brands.sql?raw";
import catalogMigration from "../../../migrations/0002_catalog.sql?raw";
import ordersMigration from "../../../migrations/0003_orders.sql?raw";
import orderCoreMigration from "../../../migrations/0004_order_core.sql?raw";
import adminTasksMigration from "../../../migrations/0005_admin_tasks.sql?raw";
import { NEUTRAL_BRAND } from "../../shared/brand/neutral.ts";
import { clearBrandCache } from "../brand/resolve";
import app from "../index";
import { stripeForWebhooks } from "../payments/stripe";

const SHELL = `<!doctype html><html lang="en"><head><title>Storefront</title></head><body></body></html>`;
const assets = { fetch: async () => new Response(SHELL, { headers: { "content-type": "text/html" } }) } as unknown as Fetcher;

const STRIPE_BASE = "http://stripe.stand-in.test:12111";
const SECRET = "whsec_test_secret";
const stripeEnv = { PAYMENTS_MODE: "stripe", STRIPE_SECRET_KEY: "sk_test_placeholder", STRIPE_WEBHOOK_SECRET: SECRET, STRIPE_API_BASE: STRIPE_BASE };

function call(url: string, init: RequestInit = {}, over: Record<string, unknown> = {}) {
  return app.fetch(new Request(url, init), { ...env, ASSETS: assets, ...over } as unknown as Env);
}
function post(url: string, body: unknown, over: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return call(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }, over);
}
const one = async <T = any>(sql: string, ...binds: unknown[]) => (await env.DB.prepare(sql).bind(...binds).first<T>()) as T;
const count = async (table: string) => (await one<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)).n;

async function addProduct(slug: string, options: { status?: string; brands?: string[]; price?: number; currency?: string; age?: number; hs?: string | null } = {}) {
  await env.DB.prepare(
    `INSERT INTO products (id, slug, title, description, status, shipping_profile_id, variant_label, age_grade_min, batteries, magnets, small_parts, contains_plant_material, cpsc_regulated, cpc_file, hs_code, country_of_origin, created_at, updated_at)
     VALUES (?1, ?1, ?2, 'About it', ?3, 'tracked', 'Finish', ?4, 'none', 0, 0, 0, 0, NULL, ?5, 'CN', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
  )
    .bind(slug, `Product ${slug}`, options.status ?? "live", options.age ?? 14, options.hs === undefined ? "9503.00" : options.hs)
    .run();
  await env.DB.prepare("INSERT INTO variants (id, product_id, sku, title, price_cents, currency, position) VALUES (?1, ?2, ?3, 'Standard', ?4, ?5, 0)")
    .bind(`${slug}-v`, slug, `SKU-${slug}`, options.price ?? 1999, options.currency ?? "USD")
    .run();
  await env.DB.prepare("INSERT INTO product_images (id, product_id, file, alt, position) VALUES (?1, ?2, ?3, 'a picture', 0)").bind(`${slug}-img`, slug, `${slug}.png`).run();
  for (const brand of options.brands ?? ["alpha"]) await env.DB.prepare("INSERT INTO brand_products (brand_slug, product_id) VALUES (?1, ?2)").bind(brand, slug).run();
}

beforeAll(async () => {
  for (const migration of [brandsMigration, catalogMigration, ordersMigration, orderCoreMigration, adminTasksMigration]) {
    for (const statement of migration.split("--> statement-breakpoint")) await env.DB.prepare(statement.trim()).run();
  }
});

let stripeCalls: { url: string; headers: Headers; params: URLSearchParams }[] = [];
let stripeStatus = 200;

beforeEach(async () => {
  clearBrandCache();
  stripeCalls = [];
  stripeStatus = 200;
  for (const table of ["email_outbox", "fulfillments", "operator_tasks", "vendor_offers", "vendors", "order_items", "orders", "order_counters", "webhook_events", "checkout_sessions", "brand_products", "product_images", "variants", "products", "shipping_profiles", "brands"]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  for (const [slug, name, host, prefix] of [["alpha", "Alpha Shop", "alpha.test", "ALP"], ["beta", "Beta Shop", "beta.test", "BET"]] as const) {
    const brand = {
      ...NEUTRAL_BRAND,
      slug,
      name,
      orderPrefix: prefix,
      hostnames: [host],
      statementDescriptorSuffix: `${name.split(" ")[0]}SHOP`.toUpperCase(),
      checkout: { displayName: name, primaryColor: "#112233", buttonColor: "#445566", fontFamily: "lato", borderStyle: "pill" },
    };
    await env.DB.prepare("INSERT INTO brands (slug, hostnames, config, updated_at) VALUES (?1, ?2, ?3, '2026-01-01T00:00:00Z')").bind(slug, JSON.stringify([host]), JSON.stringify(brand)).run();
  }
  await env.DB.prepare("INSERT INTO shipping_profiles VALUES ('tracked', 'Tracked, duties paid', 2, 4, 7, 15)").run();
  await addProduct("lamp", { price: 3999, brands: ["alpha", "beta"] });
  await addProduct("gear", { price: 1500 });
  await addProduct("draft", { status: "draft" });
  await addProduct("beta-only", { brands: ["beta"] });
  await addProduct("kid", { age: 8 });
  await addProduct("nohs", { hs: null });

  // A stand-in for the Stripe API (AQ-03): the Worker is pointed at it through STRIPE_API_BASE.
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(STRIPE_BASE)) throw new Error(`unexpected outside request: ${url}`);
    const headers = new Headers(init?.headers);
    stripeCalls.push({ url, headers, params: new URLSearchParams(String(init?.body ?? "")) });
    if (stripeStatus !== 200) return new Response(JSON.stringify({ error: { message: "boom", type: "api_error" } }), { status: stripeStatus, headers: { "content-type": "application/json" } });
    const id = `cs_test_${stripeCalls.length}`;
    return new Response(JSON.stringify({ id, object: "checkout.session", url: `https://checkout.stripe.test/c/pay/${id}` }), { headers: { "content-type": "application/json" } });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("cart pricing is server-side (CT-02)", () => {
  it("prices from the catalog, merges duplicates, and reports what cannot be bought", async () => {
    const response = await post("http://alpha.test/api/cart/quote", {
      items: [{ variantId: "lamp-v", quantity: 2 }, { variantId: "lamp-v", quantity: 1 }, { variantId: "draft-v", quantity: 1 }, { variantId: "beta-only-v", quantity: 1 }, { variantId: "kid-v", quantity: 1 }, { variantId: "nohs-v", quantity: 1 }, { variantId: "nope", quantity: 1 }],
    });
    const quote = (await response.json()) as any;
    expect(response.status).toBe(200);
    expect(quote.lines).toHaveLength(1);
    expect(quote.lines[0]).toMatchObject({ variantId: "lamp-v", title: "Product lamp", quantity: 3, unitPriceCents: 3999, lineTotalCents: 11997 });
    expect(quote.unavailable.sort()).toEqual(["beta-only-v", "draft-v", "kid-v", "nohs-v", "nope"]);
    expect(quote.subtotalCents).toBe(11997);
    expect(quote.shipping.amountCents).toBe(0); // over the free-shipping threshold
    expect(quote.totalCents).toBe(11997);
    expect(quote.deliveryDays).toEqual({ min: 9, max: 19 });
  });

  it("charges flat shipping below the free-shipping threshold", async () => {
    const quote = (await (await post("http://alpha.test/api/cart/quote", { items: [{ variantId: "gear-v", quantity: 1 }] })).json()) as any;
    expect(quote.shipping.amountCents).toBe(499);
    expect(quote.totalCents).toBe(1999);
  });

  it("rejects malformed carts", async () => {
    for (const body of [{}, { items: [] }, { items: [{ variantId: "lamp-v", quantity: 0 }] }, { items: [{ variantId: "lamp-v", quantity: 1.5 }] }, { items: [{ variantId: "lamp-v", quantity: 99 }] }, "nope"]) {
      expect((await post("http://alpha.test/api/cart/quote", body)).status).toBe(400);
    }
    expect((await call("http://alpha.test/api/cart/quote", { method: "POST", body: "not json" })).status).toBe(400);
  });
});

describe("POST /api/checkout with Stripe (CP-01, CP-02)", () => {
  it("opens a hosted session with server prices, branding, US-only addresses, shipping, promo codes and the descriptor suffix", async () => {
    // The browser tries to name its own price; it is ignored.
    const response = await post("http://alpha.test/api/checkout", { items: [{ variantId: "lamp-v", quantity: 2, priceCents: 1, unit_amount: 1 }] }, stripeEnv);
    expect(response.status).toBe(200);
    expect(((await response.json()) as any).url).toBe("https://checkout.stripe.test/c/pay/cs_test_1");

    expect(stripeCalls).toHaveLength(1);
    const call0 = stripeCalls[0]!;
    // AQ-03: the request went to the configured base URL.
    expect(call0.url).toBe(`${STRIPE_BASE}/v1/checkout/sessions`);
    expect(call0.headers.get("authorization")).toBe("Bearer sk_test_placeholder");
    const p = call0.params;
    expect(p.get("mode")).toBe("payment");
    expect(p.get("line_items[0][price_data][unit_amount]")).toBe("3999");
    expect(p.get("line_items[0][quantity]")).toBe("2");
    expect(p.get("line_items[0][price_data][currency]")).toBe("usd");
    expect(p.get("line_items[0][price_data][product_data][name]")).toBe("Product lamp (Standard)");
    expect(p.get("shipping_address_collection[allowed_countries][0]")).toBe("US");
    expect(p.get("shipping_address_collection[allowed_countries][1]")).toBeNull();
    expect(p.get("allow_promotion_codes")).toBe("true");
    expect(p.get("payment_intent_data[statement_descriptor_suffix]")).toBe("ALPHASHOP");
    expect(p.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]")).toBe("0");
    expect(p.get("shipping_options[0][shipping_rate_data][delivery_estimate][maximum][value]")).toBe("19");
    expect(p.get("branding_settings[display_name]")).toBe("Alpha Shop");
    expect(p.get("branding_settings[button_color]")).toBe("#445566");
    expect(p.get("branding_settings[font_family]")).toBe("lato");
    expect(p.get("branding_settings[border_style]")).toBe("pill");
    expect(p.get("success_url")).toBe("http://alpha.test/checkout/success?session_id={CHECKOUT_SESSION_ID}");
    expect(p.get("cancel_url")).toBe("http://alpha.test/cart");
    expect(call0.headers.get("idempotency-key")).toMatch(/^checkout-/);

    const record = await one<any>("SELECT * FROM checkout_sessions");
    expect(record).toMatchObject({ brand_slug: "alpha", stripe_session_id: "cs_test_1", subtotal_cents: 7998, shipping_cents: 0, currency: "USD", status: "open" });
    expect(p.get("metadata[checkout_id]")).toBe(record.id);
    expect(p.get("metadata[brand]")).toBe("alpha");
  });

  it("uses the brand of the host, so another brand's checkout is branded and priced separately", async () => {
    await post("http://beta.test/api/checkout", { items: [{ variantId: "lamp-v", quantity: 1 }] }, stripeEnv);
    expect(stripeCalls[0]!.params.get("branding_settings[display_name]")).toBe("Beta Shop");
    expect(stripeCalls[0]!.params.get("payment_intent_data[statement_descriptor_suffix]")).toBe("BETASHOP");
  });

  it("refuses carts with unavailable items without calling Stripe", async () => {
    const response = await post("http://alpha.test/api/checkout", { items: [{ variantId: "lamp-v", quantity: 1 }, { variantId: "draft-v", quantity: 1 }] }, stripeEnv);
    expect(response.status).toBe(409);
    expect(((await response.json()) as any).unavailable).toEqual(["draft-v"]);
    expect(stripeCalls).toHaveLength(0);
    expect(await count("checkout_sessions")).toBe(0);
  });

  it("refuses mixed currencies", async () => {
    await addProduct("euro", { currency: "EUR" });
    const response = await post("http://alpha.test/api/checkout", { items: [{ variantId: "lamp-v", quantity: 1 }, { variantId: "euro-v", quantity: 1 }] }, stripeEnv);
    expect(response.status).toBe(400);
  });

  it("answers 502 and leaves no record when Stripe fails, and never logs the key", async () => {
    stripeStatus = 500;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await post("http://alpha.test/api/checkout", { items: [{ variantId: "lamp-v", quantity: 1 }] }, stripeEnv);
    expect(response.status).toBe(502);
    expect(await count("checkout_sessions")).toBe(0);
    expect(JSON.stringify(log.mock.calls)).not.toContain("sk_test_placeholder");
    log.mockRestore();
  });

  it("answers 503 when the Stripe key is missing", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await post("http://alpha.test/api/checkout", { items: [{ variantId: "lamp-v", quantity: 1 }] }, { ...stripeEnv, STRIPE_SECRET_KEY: undefined });
    expect(response.status).toBe(502);
    log.mockRestore();
  });

  it("has no brand for an unknown host", async () => {
    expect((await post("http://nobody.test/api/checkout", { items: [{ variantId: "lamp-v", quantity: 1 }] }, stripeEnv)).status).toBe(404);
  });
});

describe("fake payments cannot run in production (CP-04)", () => {
  it.each(["production", "staging", undefined])("refuses checkout and hides the fake pages when APP_ENV is %s", async (appEnv) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const over = { PAYMENTS_MODE: "fake", APP_ENV: appEnv };
    const response = await post("http://alpha.test/api/checkout", { items: [{ variantId: "lamp-v", quantity: 1 }] }, over);
    expect(response.status).toBe(503);
    expect(await count("checkout_sessions")).toBe(0);
    expect((await call("http://alpha.test/api/checkout/fake/anything", {}, over)).status).toBe(404);
    expect((await post("http://alpha.test/api/checkout/fake/anything/complete", {}, over)).status).toBe(404);
    log.mockRestore();
  });

  it("hides the fake pages in real Stripe mode and the outbox outside development", async () => {
    expect((await call("http://alpha.test/api/checkout/fake/anything", {}, stripeEnv)).status).toBe(404);
    expect((await call("http://alpha.test/api/dev/outbox", {}, { APP_ENV: "production" })).status).toBe(404);
    expect((await call("http://alpha.test/api/dev/outbox", {}, { APP_ENV: "development" })).status).toBe(200);
  });

  it("refuses an unknown PAYMENTS_MODE", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post("http://alpha.test/api/checkout", { items: [{ variantId: "lamp-v", quantity: 1 }] }, { PAYMENTS_MODE: "other" })).status).toBe(503);
    log.mockRestore();
  });
});

// ---- webhook ----

async function openSession(host = "alpha.test", items = [{ variantId: "lamp-v", quantity: 2 }]) {
  const response = await post(`http://${host}/api/checkout`, { items }, stripeEnv);
  expect(response.status).toBe(200);
  const record = await one<any>("SELECT * FROM checkout_sessions ORDER BY created_at DESC, rowid DESC LIMIT 1");
  return { checkoutId: record.id as string, sessionId: record.stripe_session_id as string, subtotal: record.subtotal_cents as number, shipping: record.shipping_cents as number };
}

function sessionEvent(s: { checkoutId: string; sessionId: string; subtotal: number; shipping: number }, over: { id?: string; type?: string; discount?: number; subtotal?: number; total?: number; status?: string; email?: string | null } = {}) {
  const discount = over.discount ?? 0;
  return {
    id: over.id ?? "evt_1",
    object: "event",
    type: over.type ?? "checkout.session.completed",
    data: {
      object: {
        id: s.sessionId,
        object: "checkout.session",
        payment_status: over.status ?? "paid",
        currency: "usd",
        amount_subtotal: over.subtotal ?? s.subtotal,
        amount_total: over.total ?? s.subtotal + s.shipping - discount,
        total_details: { amount_discount: discount, amount_shipping: s.shipping },
        metadata: { checkout_id: s.checkoutId, brand: "alpha" },
        customer_details: over.email === null ? { email: null } : { email: over.email ?? "Shopper@Example.test", name: "Sam Shopper" },
        shipping_details: { name: "Sam Shopper", address: { line1: "1 Demo Way", city: "Springfield", state: "IL", postal_code: "62701", country: "US" } },
      },
    },
  };
}

async function deliver(event: unknown, options: { secret?: string; signed?: boolean } = {}) {
  const payload = JSON.stringify(event);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options.signed !== false) {
    headers["stripe-signature"] = await stripeForWebhooks().webhooks.generateTestHeaderStringAsync({ payload, secret: options.secret ?? SECRET, cryptoProvider: undefined as never });
  }
  return call("http://alpha.test/api/webhooks/stripe", { method: "POST", headers, body: payload }, stripeEnv);
}

describe("Stripe webhook (CP-03)", () => {
  it("rejects a missing or bad signature and creates nothing", async () => {
    const s = await openSession();
    const event = sessionEvent(s);
    expect((await deliver(event, { signed: false })).status).toBe(400);
    expect((await deliver(event, { secret: "whsec_wrong" })).status).toBe(400);
    const tampered = await call("http://alpha.test/api/webhooks/stripe", { method: "POST", headers: { "stripe-signature": "t=1,v1=abcd" }, body: JSON.stringify(event) }, stripeEnv);
    expect(tampered.status).toBe(400);
    expect(await count("orders")).toBe(0);
    expect(await count("webhook_events")).toBe(0);
  });

  it("answers 503 when the webhook secret is not configured", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await call("http://alpha.test/api/webhooks/stripe", { method: "POST", headers: { "stripe-signature": "x" }, body: "{}" }, { ...stripeEnv, STRIPE_WEBHOOK_SECRET: undefined });
    expect(response.status).toBe(503);
    log.mockRestore();
  });

  it("turns a paid session into one order with a brand-prefixed number, starts the workflow and sends the confirmation", async () => {
    const s = await openSession();
    const response = await deliver(sessionEvent(s));
    expect(response.status).toBe(200);
    expect(((await response.json()) as any).result).toBe("created");

    const order = await one<any>("SELECT * FROM orders");
    expect(order).toMatchObject({ number: "ALP-1001", brand_slug: "alpha", email: "shopper@example.test", customer_name: "Sam Shopper", currency: "USD", subtotal_cents: 7998, shipping_cents: 0, total_cents: 7998, stripe_session_id: s.sessionId });
    expect(order.workflow_started_at).toBeTruthy();
    expect(order.confirmation_sent_at).toBeTruthy();
    // The workflow starts at once and moves the order on (here it has no vendor offer, so it needs attention).
    expect(["paid", "placing", "needsAttention"]).toContain(order.status);
    expect(JSON.parse(order.shipping_address)).toMatchObject({ line1: "1 Demo Way", postalCode: "62701", country: "US" });
    const items = (await env.DB.prepare("SELECT * FROM order_items").all<any>()).results;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ sku: "SKU-lamp", quantity: 2, unit_price_cents: 3999, title: "Product lamp" });

    const mail = await one<any>("SELECT * FROM email_outbox");
    expect(mail).toMatchObject({ to_address: "shopper@example.test", from_name: "Alpha Shop", brand_slug: "alpha" });
    expect(mail.subject).toBe("Your Alpha Shop order ALP-1001");
    expect(mail.body_text).toContain("ALP-1001");
    expect(mail.body_html).toContain("Alpha Shop");
    expect((await one<any>("SELECT status FROM checkout_sessions")).status).toBe("complete");
  });

  it("skips a duplicate event: one order, one email", async () => {
    const s = await openSession();
    const event = sessionEvent(s);
    expect(((await (await deliver(event)).json()) as any).result).toBe("created");
    const again = await deliver(event);
    expect(again.status).toBe(200);
    expect(((await again.json()) as any).result).toBe("duplicate");
    expect(await count("orders")).toBe(1);
    expect(await count("email_outbox")).toBe(1);
    expect(await count("order_counters")).toBe(1);
    expect((await one<any>("SELECT last_number AS n FROM order_counters")).n).toBe(1001);
  });

  it("makes one order even when different events or racing deliveries report the same session", async () => {
    const s = await openSession();
    const results = await Promise.all([deliver(sessionEvent(s, { id: "evt_a" })), deliver(sessionEvent(s, { id: "evt_b" })), deliver(sessionEvent(s, { id: "evt_c", type: "checkout.session.async_payment_succeeded" }))]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await count("orders")).toBe(1);
    expect(await count("order_items")).toBe(1);
    expect(await count("email_outbox")).toBe(1);
  });

  it("numbers orders per brand", async () => {
    const a1 = await openSession();
    await deliver(sessionEvent(a1, { id: "e1" }));
    const a2 = await openSession();
    await deliver(sessionEvent(a2, { id: "e2" }));
    const b1 = await openSession("beta.test", [{ variantId: "beta-only-v", quantity: 1 }]);
    await deliver({ ...sessionEvent(b1, { id: "e3" }) });
    const numbers = (await env.DB.prepare("SELECT number FROM orders ORDER BY number").all<{ number: string }>()).results.map((r) => r.number);
    expect(numbers).toEqual(["ALP-1001", "ALP-1002", "BET-1001"]);
  });

  it("refuses a paid session whose amounts differ from the server's prices (tampered price)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const s = await openSession();
    for (const [i, over] of [{ subtotal: 100, total: 100 }, { total: 1 }, { discount: -500 }, { discount: s.subtotal + 1 }].entries()) {
      const response = await deliver(sessionEvent(s, { id: `evt_bad_${i}`, ...over }));
      expect(response.status).toBe(400);
      expect(((await response.json()) as any).result).toBe("amount_mismatch");
    }
    // A session id that is not the one we opened for this checkout.
    expect((await deliver(sessionEvent({ ...s, sessionId: "cs_test_other" }, { id: "evt_other" }))).status).toBe(400);
    expect(await count("orders")).toBe(0);
    log.mockRestore();
  });

  it("accepts a promotion code discount that Stripe applied", async () => {
    const s = await openSession();
    expect((await deliver(sessionEvent(s, { discount: 800 }))).status).toBe(200);
    expect(await one<any>("SELECT discount_cents, total_cents FROM orders")).toEqual({ discount_cents: 800, total_cents: 7198 });
  });

  it("does not create an order until a delayed payment is paid", async () => {
    const s = await openSession();
    expect(((await (await deliver(sessionEvent(s, { id: "evt_p", status: "unpaid" }))).json()) as any).result).toBe("unpaid");
    expect(await count("orders")).toBe(0);
    expect((await deliver(sessionEvent(s, { id: "evt_q", type: "checkout.session.async_payment_succeeded" }))).status).toBe(200);
    expect(await count("orders")).toBe(1);
  });

  it("marks an expired session expired and creates no order", async () => {
    const s = await openSession();
    const response = await deliver(sessionEvent(s, { id: "evt_x", type: "checkout.session.expired", status: "unpaid" }));
    expect(((await response.json()) as any).result).toBe("expired");
    expect((await one<any>("SELECT status FROM checkout_sessions")).status).toBe("expired");
    expect(await count("orders")).toBe(0);
  });

  it("does not let a late expiry event undo a completed checkout", async () => {
    const s = await openSession();
    await deliver(sessionEvent(s, { id: "e_paid" }));
    await deliver(sessionEvent(s, { id: "e_exp", type: "checkout.session.expired" }));
    expect((await one<any>("SELECT status FROM checkout_sessions")).status).toBe("complete");
    expect(await count("orders")).toBe(1);
  });

  it("ignores sessions this store did not open and event types it does not use", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const stranger = { checkoutId: "no-such", sessionId: "cs_test_stranger", subtotal: 100, shipping: 0 };
    expect(((await (await deliver(sessionEvent(stranger, { id: "e_s" }))).json()) as any).result).toBe("unknown_session");
    expect(((await (await deliver({ id: "e_t", type: "charge.refunded", data: { object: {} } })).json()) as any).result).toBe("ignored");
    expect(await count("orders")).toBe(0);
    log.mockRestore();
  });

  it("keeps the order when the confirmation email cannot be sent", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const s = await openSession();
    // Production sending is on, but no EMAIL_FROM is set, so the send fails.
    const failing = { ...stripeEnv, APP_ENV: "production", EMAIL_FROM: undefined };
    const payload = JSON.stringify(sessionEvent(s));
    const signature = await stripeForWebhooks().webhooks.generateTestHeaderStringAsync({ payload, secret: SECRET, cryptoProvider: undefined as never });
    const response = await call("http://alpha.test/api/webhooks/stripe", { method: "POST", headers: { "stripe-signature": signature }, body: payload }, failing);
    expect(response.status).toBe(200);
    const order = await one<any>("SELECT * FROM orders");
    expect(order.confirmation_sent_at).toBeNull();
    expect(order.workflow_started_at).toBeTruthy();
    log.mockRestore();
  });
});

describe("order lookup (OF-07, NG-02)", () => {
  async function placeOrder() {
    const s = await openSession();
    await deliver(sessionEvent(s));
  }
  const lookup = (host: string, body: unknown, ip = "203.0.113.1") => post(`http://${host}/api/orders/lookup`, body, {}, { "cf-connecting-ip": ip });

  it("shows the order for the right number and email, ignoring case", async () => {
    await placeOrder();
    const response = await lookup("alpha.test", { orderNumber: "alp-1001", email: "SHOPPER@example.test" }, "203.0.113.10");
    expect(response.status).toBe(200);
    const order = (await response.json()) as any;
    expect(order).toMatchObject({ number: "ALP-1001", status: "paid", currency: "USD", totalCents: 7998, tracking: [] });
    expect(order.items).toEqual([{ title: "Product lamp", variantTitle: "Standard", quantity: 2, unitPriceCents: 3999 }]);
    expect(JSON.stringify(order)).not.toMatch(/Demo Way|62701/);
  });

  it("answers the same for a wrong email, a wrong number and another brand", async () => {
    await placeOrder();
    const wrongEmail = await lookup("alpha.test", { orderNumber: "ALP-1001", email: "other@example.test" }, "203.0.113.11");
    const wrongNumber = await lookup("alpha.test", { orderNumber: "ALP-9999", email: "shopper@example.test" }, "203.0.113.11");
    const otherBrand = await lookup("beta.test", { orderNumber: "ALP-1001", email: "shopper@example.test" }, "203.0.113.11");
    for (const r of [wrongEmail, wrongNumber, otherBrand]) {
      expect(r.status).toBe(404);
      expect(await r.json()).toEqual({ error: "not_found" });
    }
    expect((await lookup("alpha.test", { orderNumber: "x" }, "203.0.113.11")).status).toBe(400);
  });

  it("is rate-limited per client address", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) statuses.push((await lookup("alpha.test", { orderNumber: "ALP-1001", email: "x@example.test" }, "203.0.113.50")).status);
    expect(statuses.slice(0, 10).every((s) => s === 404)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
    // Another client is not affected.
    expect((await lookup("alpha.test", { orderNumber: "ALP-1001", email: "x@example.test" }, "203.0.113.51")).status).toBe(404);
  });

  it("finds the order behind a session for the success page, with a masked email", async () => {
    const s = await openSession();
    expect((await call(`http://alpha.test/api/orders/by-session?session_id=${s.sessionId}`)).status).toBe(404);
    await deliver(sessionEvent(s));
    const found = (await (await call(`http://alpha.test/api/orders/by-session?session_id=${s.sessionId}`)).json()) as any;
    expect(found).toEqual({ number: "ALP-1001", maskedEmail: "s***@example.test" });
    expect((await call(`http://beta.test/api/orders/by-session?session_id=${s.sessionId}`)).status).toBe(404);
  });
});

describe("fake checkout (PAYMENTS_MODE=fake in test)", () => {
  const fakeEnv = { PAYMENTS_MODE: "fake" };
  const details = { email: "fan@example.test", name: "Fan Demo", line1: "2 Demo Way", city: "Springfield", state: "IL", postalCode: "62701" };

  it("runs browse-to-order through the real order path, with no Stripe call", async () => {
    const opened = (await (await post("http://alpha.test/api/checkout", { items: [{ variantId: "gear-v", quantity: 1 }] }, fakeEnv)).json()) as any;
    expect(opened.url).toMatch(/^\/checkout\/fake\//);
    const id = opened.url.split("/").pop();
    const view = (await (await call(`http://alpha.test/api/checkout/fake/${id}`, {}, fakeEnv)).json()) as any;
    expect(view).toMatchObject({ status: "open", brandName: "Alpha Shop", subtotalCents: 1500, shippingCents: 499, totalCents: 1999 });

    const done = await post(`http://alpha.test/api/checkout/fake/${id}/complete`, details, fakeEnv);
    expect(done.status).toBe(200);
    const { url } = (await done.json()) as any;
    expect(url).toMatch(/^\/checkout\/success\?session_id=fake_cs_/);
    expect(stripeCalls).toHaveLength(0);
    expect(await one<any>("SELECT number, total_cents, email FROM orders")).toEqual({ number: "ALP-1001", total_cents: 1999, email: "fan@example.test" });
    expect(await count("email_outbox")).toBe(1);

    // Paying twice does not make a second order.
    expect((await post(`http://alpha.test/api/checkout/fake/${id}/complete`, details, fakeEnv)).status).toBe(200);
    expect(await count("orders")).toBe(1);
  });

  it("refuses to pay an expired session (410)", async () => {
    const opened = (await (await post("http://alpha.test/api/checkout", { items: [{ variantId: "gear-v", quantity: 1 }] }, fakeEnv)).json()) as any;
    const id = opened.url.split("/").pop();
    await env.DB.prepare("UPDATE checkout_sessions SET expires_at = '2020-01-01T00:00:00Z'").run();
    expect((await post(`http://alpha.test/api/checkout/fake/${id}/complete`, details, fakeEnv)).status).toBe(410);
    expect((await one<any>("SELECT status FROM checkout_sessions")).status).toBe("expired");
    expect(((await (await call(`http://alpha.test/api/checkout/fake/${id}`, {}, fakeEnv)).json()) as any).status).toBe("expired");
    expect(await count("orders")).toBe(0);
  });

  it("validates the details and knows only its own sessions", async () => {
    const opened = (await (await post("http://alpha.test/api/checkout", { items: [{ variantId: "gear-v", quantity: 1 }] }, fakeEnv)).json()) as any;
    const id = opened.url.split("/").pop();
    expect((await post(`http://alpha.test/api/checkout/fake/${id}/complete`, { ...details, email: "nope" }, fakeEnv)).status).toBe(400);
    expect((await post("http://alpha.test/api/checkout/fake/missing/complete", details, fakeEnv)).status).toBe(404);
  });

  it("keeps the brand preview parameter on its return links outside production", async () => {
    const opened = (await (await post("http://alpha.test/api/checkout?brand=beta", { items: [{ variantId: "beta-only-v", quantity: 1 }] }, fakeEnv)).json()) as any;
    expect(opened.url).toMatch(/\?brand=beta$/);
  });
});
