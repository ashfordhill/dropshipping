import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import demoBrandJson from "../../../fixtures/brands/demo/brand.json?raw";
import { SCENARIOS } from "../fulfillment/scenarios";
import app from "../index";
import { seedScenario } from "../simulator/run";
import { applyMigrations } from "../test/migrate";
import { brandVoice, buildPrompt, parseListing } from "./listing-draft";

// SR-01, SR-03, AD-02: the sourcing pipeline through the admin API. The development bypass stands in for Cloudflare
// Access; access.test.ts covers the token itself.
const SHELL = `<!doctype html><html lang="en"><head><title>Storefront</title></head><body></body></html>`;
const assets = { fetch: async () => new Response(SHELL, { headers: { "content-type": "text/html" } }) } as unknown as Fetcher;
const call = (path: string, init: RequestInit = {}, over: Record<string, unknown> = {}) =>
  app.fetch(new Request(`http://sim.example.test${path}`, init), { ...env, ASSETS: assets, APP_ENV: "development", ...over } as unknown as Env);
const send = (method: string, path: string, body?: unknown, over: Record<string, unknown> = {}) =>
  call(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, over);
const json = async (response: Response) => (await response.json()) as any;

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const ticked = { noPlantMaterial: true, noKnockoff: true };
const base = {
  title: "Pocket desk fan",
  platform: "1688",
  sourceUrl: "https://example.test/item/1",
  trendNotes: "Selling well in short videos.",
  supplierCostCents: 600,
  agentFeeCents: 100,
  shippingCents: 1000,
  packagingCents: 50,
  targetPriceCents: 3999,
};

beforeAll(async () => {
  await applyMigrations();
  await seedScenario(env, SCENARIOS[0]!, 480);
  await env.DB.prepare("INSERT INTO vendors (id, name, notes, active, created_at) VALUES ('src-vendor', 'Demo Source Vendor', '', 1, '2026-11-23T00:00:00Z')").run();
});

async function make(over: Record<string, unknown> = {}) {
  const response = await send("POST", "/api/admin/candidates", { ...base, ...over });
  expect(response.status).toBe(201);
  return (await json(response)).data as any;
}

async function photo(id: string, file = "fan.png") {
  const form = new FormData();
  form.set("file", new File([PNG], file, { type: "image/png" }));
  form.set("alt", "The fan on a desk");
  return call(`/api/admin/candidates/${id}/photos`, { method: "POST", body: form });
}

describe("candidates (SR-01)", () => {
  it("creates a candidate with the margin worked out, and reads it back", async () => {
    const c = await make({ checklist: { noPlantMaterial: true }, rubric: { demand: 4, quality: 2 } });
    expect(c).toMatchObject({ status: "idea", platform: "1688", rubricAverage: 3, photoCount: 0 });
    expect(c.id).toMatch(/^cand-[0-9a-f]{10}$/);
    expect(c.margin).toMatchObject({ landedCostCents: 1750, contributionCents: 1943, breakEvenRoas: 2.06 });
    expect(c.approvalBlockers).toEqual(['Tick "Not a copy of a designer toy, licensed character or another brand" before approving.']);
    const read = await json(await call(`/api/admin/candidates/${c.id}`));
    expect(read.data.checklist).toMatchObject({ noPlantMaterial: true, noKnockoff: false });
  });

  it("covers every platform on the board and refuses a bad one, a bad link and a missing title", async () => {
    for (const platform of ["amazon", "instagram", "tiktok", "taobao", "1688", "aliexpress", "rednote", "alibaba", "other"]) {
      expect((await send("POST", "/api/admin/candidates", { ...base, platform })).status).toBe(201);
    }
    expect((await send("POST", "/api/admin/candidates", { ...base, platform: "ebay" })).status).toBe(400);
    expect((await send("POST", "/api/admin/candidates", { ...base, sourceUrl: "javascript:alert(1)" })).status).toBe(400);
    expect((await send("POST", "/api/admin/candidates", { ...base, title: " " })).status).toBe(400);
    expect((await send("POST", "/api/admin/candidates", { ...base, targetPriceCents: 12.5 })).status).toBe(400);
  });

  it("keeps a samples log, a rubric and notes, and edits them", async () => {
    const c = await make({ title: "Sample tracked", status: "sampling" });
    const saved = await send("PUT", `/api/admin/candidates/${c.id}`, {
      ...base,
      title: "Sample tracked",
      status: "sampling",
      samples: [{ label: "First sample", status: "in_transit", trackingNumber: "TRK123", costCents: 850, date: "2026-11-20", note: "From the agent" }],
      rubric: { demand: 5, uniqueness: 3, quality: 4, shipping: 4, compliance: 5 },
      rubricNotes: "Feels solid.",
    });
    expect(saved.status).toBe(200);
    const body = (await json(saved)).data;
    expect(body.samples).toHaveLength(1);
    expect(body.samples[0]).toMatchObject({ label: "First sample", status: "in_transit", trackingNumber: "TRK123", costCents: 850 });
    expect(body.samples[0].id).toMatch(/^s-/);
    expect(body.rubricAverage).toBe(4.2);
    expect((await send("PUT", `/api/admin/candidates/${c.id}`, { ...base, samples: [{ label: "x", status: "lost" }] })).status).toBe(400);
    expect((await send("PUT", `/api/admin/candidates/${c.id}`, { ...base, rubric: { demand: 6 } })).status).toBe(400);
    expect((await send("PUT", "/api/admin/candidates/cand-nope", base)).status).toBe(404);
  });

  it("filters the list by status, platform and text", async () => {
    await make({ title: "Findable gadget", platform: "tiktok", status: "researching" });
    const find = async (filter: object) => (await json(await call(`/api/admin/candidates?filter=${encodeURIComponent(JSON.stringify(filter))}`))) as any;
    const byStatus = await find({ status: "researching" });
    expect(byStatus.data.map((r: any) => r.title)).toContain("Findable gadget");
    expect(byStatus.data.every((r: any) => r.status === "researching")).toBe(true);
    expect((await find({ platform: "tiktok", q: "findable" })).data).toHaveLength(1);
    expect((await find({ q: "no such thing" })).total).toBe(0);
  });

  it("stores photos in R2 for the back office only, and removes them", async () => {
    const c = await make({ title: "Photo candidate" });
    const up = await photo(c.id, "Fan Front.PNG");
    expect(up.status).toBe(201);
    const photos = (await json(up)).data.photos;
    expect(photos).toEqual([{ file: "fan-front.png", alt: "The fan on a desk", url: `/api/admin/media/candidates/${c.id}/fan-front.png` }]);
    expect(await env.MEDIA.head(`candidates/${c.id}/fan-front.png`)).not.toBeNull();
    expect((await call(`/api/admin/media/candidates/${c.id}/fan-front.png`)).status).toBe(200);
    expect((await call(`/api/media/candidates/${c.id}/fan-front.png`)).status).toBe(404);
    const form = new FormData();
    form.set("file", new File([new TextEncoder().encode("not an image")], "x.png"));
    form.set("alt", "Nothing");
    expect((await call(`/api/admin/candidates/${c.id}/photos`, { method: "POST", body: form })).status).toBe(400);
    expect((await photo("cand-nope")).status).toBe(404);
    const removed = await send("DELETE", `/api/admin/candidates/${c.id}/photos/fan-front.png`);
    expect((await json(removed)).data.photos).toEqual([]);
    expect(await env.MEDIA.head(`candidates/${c.id}/fan-front.png`)).toBeNull();
  });

  it("deletes a candidate and its photos", async () => {
    const c = await make({ title: "Short lived" });
    await photo(c.id);
    expect((await send("DELETE", `/api/admin/candidates/${c.id}`)).status).toBe(200);
    expect(await env.MEDIA.head(`candidates/${c.id}/fan.png`)).toBeNull();
    expect((await call(`/api/admin/candidates/${c.id}`)).status).toBe(404);
  });

  it("is closed without the Access token", async () => {
    const closed = await call("/api/admin/candidates", {}, { APP_ENV: "production" });
    expect(closed.status).toBeGreaterThanOrEqual(401);
  });
});

describe("approval and conversion (SR-03, CT-03)", () => {
  const convert = { slug: "pocket-fan", sku: "FAN-1", vendorId: "src-vendor", adapter: "assisted", adapterConfig: '{"channel":"wechat"}', vendorSku: "WX-FAN", shippingProfileId: "tracked", brands: ["sim"] };

  async function approved(over: Record<string, unknown> = {}) {
    const c = await make({ checklist: ticked, ...over });
    const done = await send("PUT", `/api/admin/candidates/${c.id}`, { ...base, ...over, checklist: ticked, status: "approved" });
    expect(done.status).toBe(200);
    return c.id as string;
  }

  it("refuses approval until the non-negotiable checklist items are ticked", async () => {
    const c = await make({ checklist: { noPlantMaterial: true } });
    const blocked = await send("PUT", `/api/admin/candidates/${c.id}`, { ...base, checklist: { noPlantMaterial: true }, status: "approved" });
    expect(blocked.status).toBe(422);
    expect(JSON.stringify(await json(blocked))).toMatch(/designer toy/);
    expect((await send("POST", "/api/admin/candidates", { ...base, status: "approved" })).status).toBe(422);
    expect((await env.DB.prepare("SELECT status FROM candidates WHERE id = ?1").bind(c.id).first<any>())!.status).toBe("idea");
  });

  it("does not let a status be set to converted by hand", async () => {
    const id = await approved({ title: "Hand converted" });
    expect((await send("PUT", `/api/admin/candidates/${id}`, { ...base, checklist: ticked, status: "converted" })).status).toBe(422);
  });

  it("turns an approved candidate into a product DRAFT with a variant, a vendor offer and its photos", async () => {
    const id = await approved({ title: "Pocket desk fan", listingTitle: "Pocket Desk Fan", listingDescription: "A small fan for a desk." });
    await photo(id);
    const done = await send("POST", `/api/admin/candidates/${id}/convert`, convert);
    expect(done.status).toBe(201);
    const body = (await json(done)).data;
    expect(body).toMatchObject({ productId: "pocket-fan", offerId: "src-vendor-FAN-1", candidate: { status: "converted", productId: "pocket-fan" } });

    const product = await json(await call("/api/admin/products/pocket-fan"));
    expect(product.data).toMatchObject({ status: "draft", title: "Pocket Desk Fan", description: "A small fan for a desk.", brands: ["sim"], variants: [{ sku: "FAN-1", priceCents: 3999, currency: "USD" }] });
    expect(product.data.images.map((i: any) => i.file)).toEqual(["fan.png"]);
    expect(await env.MEDIA.head("products/pocket-fan/fan.png")).not.toBeNull();
    // The compliance data is left blank, so the publish gate still stands between this draft and the storefront.
    expect(product.data.hsCode).toBeNull();
    expect((await send("PUT", "/api/admin/products/pocket-fan", { ...product.data, status: "live" })).status).toBe(422);

    const offer = await json(await call("/api/admin/offers/src-vendor-FAN-1"));
    expect(offer.data).toMatchObject({ vendorId: "src-vendor", variantId: "FAN-1", adapter: "assisted", adapterConfig: '{"channel":"wechat"}', vendorSku: "WX-FAN", costCents: 600, priority: 0, active: true });

    // A candidate that has a draft cannot make another.
    expect((await send("POST", `/api/admin/candidates/${id}/convert`, { ...convert, slug: "pocket-fan-2", sku: "FAN-2" })).status).toBe(409);
    expect((await send("PUT", `/api/admin/candidates/${id}`, { ...base, checklist: ticked, status: "approved" })).status).toBe(422);
  });

  it("refuses a candidate that is not approved, and bad vendors, slugs, prices and adapters, changing nothing", async () => {
    const idea = await make({ title: "Not yet" });
    expect((await send("POST", `/api/admin/candidates/${idea.id}/convert`, { ...convert, slug: "not-yet", sku: "NY-1" })).status).toBe(409);

    const id = await approved({ title: "Refused several ways" });
    const tries = [
      { ...convert, slug: "refused-a", sku: "RA-1", vendorId: "no-such-vendor" },
      { ...convert, slug: "refused-b", sku: "RB-1", shippingProfileId: "no-such-profile" },
      { ...convert, slug: "refused-c", sku: "RC-1", brands: ["no-such-brand"] },
      { ...convert, slug: "refused-d", sku: "RD-1", adapterConfig: "{}" },
      { ...convert, slug: "Bad Slug", sku: "RE-1" },
      { ...convert, slug: "pocket-fan", sku: "RF-1" },
    ];
    for (const attempt of tries) expect((await send("POST", `/api/admin/candidates/${id}/convert`, attempt)).status).toBeGreaterThanOrEqual(400);
    expect((await env.DB.prepare("SELECT status, product_id FROM candidates WHERE id = ?1").bind(id).first<any>())).toEqual({ status: "approved", product_id: null });
    for (const slug of ["refused-a", "refused-b", "refused-c", "refused-d"]) expect(await env.DB.prepare("SELECT 1 AS x FROM products WHERE id = ?1").bind(slug).first()).toBeNull();

    const free = await approved({ title: "No price", targetPriceCents: 0 });
    const noPrice = await send("POST", `/api/admin/candidates/${free}/convert`, { ...convert, slug: "no-price", sku: "NP-1" });
    expect(noPrice.status).toBe(400);
    expect(JSON.stringify(await json(noPrice))).toMatch(/selling price/);
  });

  it("refuses to convert when the checklist was loosened after approval", async () => {
    const id = await approved({ title: "Loosened" });
    await env.DB.prepare("UPDATE candidates SET checklist = ?2 WHERE id = ?1").bind(id, JSON.stringify({ noPlantMaterial: false, noKnockoff: true })).run();
    const out = await send("POST", `/api/admin/candidates/${id}/convert`, { ...convert, slug: "loosened", sku: "LO-1" });
    expect(out.status).toBe(422);
    expect(await env.DB.prepare("SELECT 1 AS x FROM products WHERE id = 'loosened'").first()).toBeNull();
  });
});

describe("optional listing draft (Workers AI)", () => {
  const demo = JSON.parse(demoBrandJson);
  const standIn = (text: string) => ({ run: async (_model: string, input: any) => ((standIn as any).last = input, { response: text }) }) as unknown as Ai;

  it("answers 503 when Workers AI is not set up", async () => {
    const c = await make({ title: "No AI" });
    const out = await send("POST", `/api/admin/candidates/${c.id}/listing-draft`, {}, { AI: undefined });
    expect(out.status).toBe(503);
    expect((await json(out)).error).toBe("ai_unavailable");
  });

  it("returns a draft in the brand's voice, saves nothing, and publishes nothing", async () => {
    await send("POST", "/api/admin/brands", { config: { ...demo, slug: "voice-demo", hostnames: ["voice-demo.example.test"], orderPrefix: "VCD" } });
    const c = await make({ title: "口袋风扇", trendNotes: "桌面小风扇，静音，USB充电" });
    const out = await send("POST", `/api/admin/candidates/${c.id}/listing-draft`, { brand: "voice-demo" }, { AI: standIn('Sure! {"title": "Pocket Desk Fan", "description": "A quiet little fan for your desk. Charges over USB."}') });
    expect(out.status).toBe(200);
    expect((await json(out)).data).toEqual({ title: "Pocket Desk Fan", description: "A quiet little fan for your desk. Charges over USB.", draft: true });
    const sent = (standIn as any).last.messages.map((m: any) => m.content).join("\n");
    expect(sent).toContain(demo.name);
    expect(sent).toContain("桌面小风扇");
    const stored = await env.DB.prepare("SELECT listing_title, listing_description, status FROM candidates WHERE id = ?1").bind(c.id).first<any>();
    expect(stored).toEqual({ listing_title: "", listing_description: "", status: "idea" });
  });

  it("turns a model failure or an empty answer into a plain error", async () => {
    const c = await make({ title: "Flaky AI" });
    const broken = { run: async () => { throw new Error("secret detail"); } } as unknown as Ai;
    const failed = await send("POST", `/api/admin/candidates/${c.id}/listing-draft`, {}, { AI: broken });
    expect(failed.status).toBe(502);
    expect(JSON.stringify(await json(failed))).not.toMatch(/secret detail/);
    expect((await send("POST", `/api/admin/candidates/${c.id}/listing-draft`, {}, { AI: standIn("   ") })).status).toBe(502);
  });
});

describe("listing draft helpers", () => {
  it("parses JSON, JSON inside prose, and plain prose; strips tags; and limits length", () => {
    expect(parseListing('{"title":"A","description":"B"}', "T")).toEqual({ title: "A", description: "B" });
    expect(parseListing('Here: {"title":"<b>A</b>","description":"B <script>x</script>"}', "T")).toEqual({ title: "A", description: "B x" });
    expect(parseListing("Just a sentence.", "Fallback")).toEqual({ title: "Fallback", description: "Just a sentence." });
    expect(parseListing("", "T")).toBeNull();
    expect(parseListing(JSON.stringify({ title: "t", description: "d".repeat(9000) }), "T")?.description).toHaveLength(4000);
  });

  it("reads a brand's voice only from valid brand JSON, and the prompt never invents a brand", () => {
    expect(brandVoice("not json")).toBeNull();
    expect(brandVoice(null)).toBeNull();
    expect(brandVoice(demoBrandJson)).toMatchObject({ name: JSON.parse(demoBrandJson).name });
    expect(buildPrompt({ title: "x", trendNotes: "", rubricNotes: "", platform: "other", brand: null }).system).toMatch(/clear, friendly/);
  });
});
