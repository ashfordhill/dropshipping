import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import brandsMigration from "../../../migrations/0001_brands.sql?raw";
import catalogMigration from "../../../migrations/0002_catalog.sql?raw";
import { NEUTRAL_BRAND } from "../../shared/brand/neutral.ts";
import { clearBrandCache } from "../brand/resolve";
import app from "../index";

const SHELL = `<!doctype html><html lang="en"><head><title>Storefront</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"></head><body><div id="root"></div></body></html>`;
const assets = {
  fetch: async () => new Response(SHELL, { headers: { "content-type": "text/html; charset=utf-8" } }),
} as unknown as Fetcher;

function get(url: string, headers: Record<string, string> = {}) {
  return app.fetch(new Request(url, { headers }), { ...env, ASSETS: assets });
}
async function json<T = any>(url: string): Promise<{ status: number; body: T }> {
  const response = await get(url);
  return { status: response.status, body: (await response.json()) as T };
}

const COMPLETE = { age: 14, batteries: "none", magnets: 0, smallParts: 0, plant: 0, regulated: 0, cpc: null as string | null, hs: "9503.00" as string | null, origin: "CN" };

async function addProduct(
  slug: string,
  options: { status?: string; brands?: string[]; collection?: string; compliance?: Partial<typeof COMPLETE>; variants?: [string, number][]; images?: string[]; title?: string; description?: string } = {},
) {
  const c = { ...COMPLETE, ...options.compliance };
  await env.DB.prepare(
    `INSERT INTO products (id, slug, title, description, status, shipping_profile_id, variant_label, age_grade_min, batteries, magnets, small_parts, contains_plant_material, cpsc_regulated, cpc_file, hs_code, country_of_origin, created_at, updated_at)
     VALUES (?1, ?1, ?2, ?3, ?4, 'tracked', 'Finish', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, '2026-01-01T00:00:00Z', '2026-02-03T04:05:06Z')`,
  )
    .bind(slug, options.title ?? slug, options.description ?? `About ${slug}`, options.status ?? "live", c.age, c.batteries, c.magnets, c.smallParts, c.plant, c.regulated, c.cpc, c.hs, c.origin)
    .run();
  for (const [i, [title, price]] of (options.variants ?? [["Standard", 1999]]).entries()) {
    await env.DB.prepare("INSERT INTO variants (id, product_id, sku, title, price_cents, currency, position) VALUES (?1, ?2, ?1, ?3, ?4, 'USD', ?5)")
      .bind(`${slug}-v${i}`, slug, title, price, i)
      .run();
  }
  for (const [i, file] of (options.images ?? [`${slug}-1.png`]).entries()) {
    await env.DB.prepare("INSERT INTO product_images (id, product_id, file, alt, position) VALUES (?1, ?2, ?3, ?4, ?5)")
      .bind(`${slug}/${file}`, slug, file, `${slug} picture ${i + 1}`, i)
      .run();
  }
  await env.DB.prepare("INSERT INTO product_collections (product_id, collection_id, position) VALUES (?1, ?2, 0)")
    .bind(slug, options.collection ?? "lighting")
    .run();
  for (const brand of options.brands ?? ["alpha"]) {
    await env.DB.prepare("INSERT INTO brand_products (brand_slug, product_id) VALUES (?1, ?2)").bind(brand, slug).run();
  }
}

beforeAll(async () => {
  for (const migration of [brandsMigration, catalogMigration]) {
    for (const statement of migration.split("--> statement-breakpoint")) await env.DB.prepare(statement.trim()).run();
  }
});

beforeEach(async () => {
  clearBrandCache();
  for (const table of ["brand_products", "product_collections", "product_images", "variants", "products", "collections", "shipping_profiles", "brands"]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  for (const [slug, name, host] of [["alpha", "Alpha Shop", "alpha.test"], ["beta", "Beta Shop", "beta.test"]] as const) {
    const brand = { ...NEUTRAL_BRAND, slug, name, hostnames: [host], seo: { title: `${name} title`, description: `About ${name}` } };
    await env.DB.prepare("INSERT INTO brands (slug, hostnames, config, updated_at) VALUES (?1, ?2, ?3, '2026-01-01T00:00:00Z')")
      .bind(slug, JSON.stringify([host]), JSON.stringify(brand))
      .run();
  }
  await env.DB.prepare("INSERT INTO shipping_profiles VALUES ('tracked', 'Tracked, duties paid', 2, 4, 7, 15)").run();
  await env.DB.prepare("INSERT INTO collections (id, slug, title, description, position) VALUES ('lighting', 'lighting', 'Lighting', 'Lamps & lights for desks.', 0), ('toys', 'toys', 'Toys', 'Toys for desks.', 1)").run();

  await addProduct("lamp", { brands: ["alpha", "beta"], title: "Glow lamp", description: "A bright lamp.\nWith two settings.", variants: [["Warm", 3999], ["Cool", 4499]], images: ["lamp-1.png", "lamp-2.png"], compliance: { batteries: "included" } });
  await addProduct("gear", { brands: ["alpha"], collection: "toys", title: "Gear puzzle", description: "Interlocking gears 100% fun_" });
  await addProduct("beta-only", { brands: ["beta"], title: "Beta thing" });
  await addProduct("drafty", { status: "draft", title: "Draft thing" });
  await addProduct("old", { status: "retired", title: "Retired thing" });
  // Live in the database, but the publish gate would refuse them (CT-03).
  await addProduct("kid", { title: "Kid thing", compliance: { age: 8 } });
  await addProduct("plantish", { title: "Plant thing", compliance: { plant: 1 } });
  await addProduct("gapped", { title: "Gap thing", compliance: { hs: null } });
});

describe("catalog API (CT-01, CT-02, CT-03, CT-04)", () => {
  it("returns a product with variants, images, badges and a delivery window", async () => {
    const { status, body } = await json("http://alpha.test/api/catalog/products/lamp");
    expect(status).toBe(200);
    expect(body.title).toBe("Glow lamp");
    expect(body.priceCents).toBe(3999);
    expect(body.priceVaries).toBe(true);
    expect(body.currency).toBe("USD");
    expect(body.variants.map((v: any) => [v.title, v.priceCents])).toEqual([["Warm", 3999], ["Cool", 4499]]);
    expect(body.images.map((i: any) => i.url)).toEqual(["/api/media/products/lamp/lamp-1.png", "/api/media/products/lamp/lamp-2.png"]);
    expect(body.badges.map((b: any) => b.label)).toEqual(["Ages 14+", "Batteries included", "Made in CN"]);
    expect(body.delivery).toMatchObject({ profileName: "Tracked, duties paid", minDays: 9, maxDays: 19 });
    expect(body.delivery.earliest).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.collections).toEqual([{ slug: "lighting", title: "Lighting" }]);
  });

  it("never exposes internal compliance fields", async () => {
    const response = await get("http://alpha.test/api/catalog/products/lamp");
    const text = await response.text();
    expect(text).not.toMatch(/hsCode|cpcFile|9503/);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("scopes everything to the brand's visibility", async () => {
    expect((await json("http://alpha.test/api/catalog/products/gear")).status).toBe(200);
    expect((await json("http://beta.test/api/catalog/products/gear")).status).toBe(404);
    expect((await json("http://beta.test/api/catalog/products/beta-only")).status).toBe(200);
    expect((await json("http://alpha.test/api/catalog/products/beta-only")).status).toBe(404);
    const alpha = await json("http://alpha.test/api/catalog/collections/lighting");
    expect(alpha.body.products.map((p: any) => p.slug)).toEqual(["lamp"]);
    const neutral = await json("http://nowhere.test/api/catalog/products/lamp");
    expect(neutral.status).toBe(404);
  });

  it("hides draft, retired and gate-failing products even though they are visible rows", async () => {
    for (const slug of ["drafty", "old", "kid", "plantish", "gapped"]) {
      expect((await json(`http://alpha.test/api/catalog/products/${slug}`)).status).toBe(404);
    }
    const search = await json("http://alpha.test/api/catalog/search?q=thing");
    expect(search.body.products).toEqual([]);
    const listed = await json("http://alpha.test/api/catalog/products?slugs=kid,plantish,gapped,drafty,old");
    expect(listed.body.products).toEqual([]);
  });

  it("returns collections with their visible products, and 404 when a brand has none", async () => {
    const toys = await json("http://alpha.test/api/catalog/collections/toys");
    expect(toys.body).toMatchObject({ slug: "toys", title: "Toys" });
    expect(toys.body.products.map((p: any) => p.slug)).toEqual(["gear"]);
    expect(toys.body.products[0]).toMatchObject({ priceCents: 1999, priceVaries: false });
    expect((await json("http://beta.test/api/catalog/collections/toys")).status).toBe(404);
    expect((await json("http://alpha.test/api/catalog/collections/missing")).status).toBe(404);
  });

  it("lists products by slug in the requested order and skips unknown ones", async () => {
    const { body } = await json("http://alpha.test/api/catalog/products?slugs=gear,nope,lamp,gear");
    expect(body.products.map((p: any) => p.slug)).toEqual(["gear", "lamp"]);
  });

  it("searches title and description, every word must match, and treats % and _ literally", async () => {
    const find = async (q: string) => (await json(`http://alpha.test/api/catalog/search?q=${encodeURIComponent(q)}`)).body.products.map((p: any) => p.slug);
    expect(await find("lamp")).toEqual(["lamp"]);
    expect(await find("BRIGHT settings")).toEqual(["lamp"]);
    expect(await find("bright gears")).toEqual([]);
    expect(await find("100%")).toEqual(["gear"]);
    expect(await find("%")).toEqual(["gear"]);
    expect(await find("fun_")).toEqual(["gear"]);
    expect(await find("_")).toEqual(["gear"]);
    expect(await find("   ")).toEqual([]);
    expect(await find("beta")).toEqual([]);
  });

  it("answers unknown API paths with JSON, not the page shell", async () => {
    const response = await get("http://alpha.test/api/nope");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
  });

  it("logs a live product that fails the gate", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await json("http://alpha.test/api/catalog/products/kid");
    expect(spy).toHaveBeenCalledWith("live product fails the publish gate and is hidden", { slug: "kid", blockers: ["cpc_required"] });
    spy.mockRestore();
  });
});

describe("edge meta tags and structured data (CT-05)", () => {
  async function html(url: string) {
    const response = await get(url);
    return { status: response.status, text: await response.text() };
  }
  const ld = (text: string) => JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(text)![1]!.replaceAll("\\u003c", "<"));

  it("puts title, description, Open Graph, Twitter tags and Product JSON-LD in the raw product HTML", async () => {
    const { status, text } = await html("http://alpha.test/products/lamp");
    expect(status).toBe(200);
    expect(text).toContain("<title>Glow lamp | Alpha Shop</title>");
    expect(text).toContain('<meta name="description" content="A bright lamp. With two settings.">');
    expect(text).toContain('<meta property="og:title" content="Glow lamp | Alpha Shop">');
    expect(text).toContain('<meta property="og:type" content="product">');
    expect(text).toContain('<meta property="og:url" content="http://alpha.test/products/lamp">');
    expect(text).toContain('<meta property="og:image" content="http://alpha.test/api/media/products/lamp/lamp-1.png">');
    expect(text).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(text).toContain('<meta name="twitter:title" content="Glow lamp | Alpha Shop">');
    expect(text).toContain('<meta name="twitter:image" content="http://alpha.test/api/media/products/lamp/lamp-1.png">');
    expect(text).toContain('<link rel="canonical" href="http://alpha.test/products/lamp">');
    // The brand's generic title must not remain alongside the product's.
    expect(text).not.toContain("<title>Alpha Shop title");
    expect(text).not.toContain('content="Alpha Shop title"');

    const data = ld(text);
    expect(data["@type"]).toBe("Product");
    expect(data.name).toBe("Glow lamp");
    expect(data.brand).toEqual({ "@type": "Brand", name: "Alpha Shop" });
    expect(data.image).toEqual(["http://alpha.test/api/media/products/lamp/lamp-1.png", "http://alpha.test/api/media/products/lamp/lamp-2.png"]);
    expect(data.offers.map((o: any) => [o.name, o.price, o.priceCurrency])).toEqual([["Warm", "39.99", "USD"], ["Cool", "44.99", "USD"]]);
  });

  it("puts the same tags and Product entries in collection HTML", async () => {
    const { status, text } = await html("http://alpha.test/collections/lighting");
    expect(status).toBe(200);
    expect(text).toContain("<title>Lighting | Alpha Shop</title>");
    expect(text).toContain('<meta name="description" content="Lamps &amp; lights for desks.">');
    expect(text).toContain('<meta property="og:title" content="Lighting | Alpha Shop">');
    expect(text).toContain('<meta name="twitter:card" content="summary_large_image">');
    const data = ld(text);
    expect(data["@type"]).toBe("CollectionPage");
    expect(data.mainEntity.itemListElement).toHaveLength(1);
    expect(data.mainEntity.itemListElement[0].item).toMatchObject({ "@type": "Product", name: "Glow lamp", url: "http://alpha.test/products/lamp" });
    expect(data.mainEntity.itemListElement[0].item.offers.price).toBe("39.99");
  });

  it("follows the brand: another brand's page has its own name and sees only its products", async () => {
    const { text } = await html("http://beta.test/products/lamp");
    expect(text).toContain("<title>Glow lamp | Beta Shop</title>");
    expect((await html("http://beta.test/products/gear")).status).toBe(404);
  });

  it("escapes markup in product text and keeps JSON-LD from closing its script", async () => {
    await addProduct("tricky", { title: 'Evil "</script><b>" lamp', description: "x </script><script>alert(1)</script>" });
    const { text } = await html("http://alpha.test/products/tricky");
    expect(text).not.toContain("<script>alert(1)");
    expect(text).not.toMatch(/<b>"/);
    expect(ld(text).name).toBe('Evil "</script><b>" lamp');
  });

  it("returns a real 404 status, still with the page, for unknown, hidden and gate-failing products and collections", async () => {
    for (const path of ["/products/nope", "/products/drafty", "/products/kid", "/collections/nope"]) {
      const { status, text } = await html(`http://alpha.test${path}`);
      expect(status, path).toBe(404);
      expect(text).toContain('<div id="root">');
      expect(text).not.toContain("application/ld+json");
    }
    expect((await html("http://beta.test/collections/toys")).status).toBe(404);
  });

  it("leaves other pages with the brand's own tags and a 200", async () => {
    const { status, text } = await html("http://alpha.test/policies/returns");
    expect(status).toBe(200);
    expect(text).toContain("<title>Alpha Shop title</title>");
    expect(text).not.toContain("application/ld+json");
  });
});

describe("robots.txt and sitemap.xml", () => {
  it("serves robots.txt pointing at the sitemap", async () => {
    const response = await get("http://alpha.test/robots.txt");
    expect(response.headers.get("content-type")).toContain("text/plain");
    const text = await response.text();
    expect(text).toContain("Disallow: /api/");
    expect(text).toContain("Sitemap: http://alpha.test/sitemap.xml");
  });

  it("lists only what the brand shows, with dates", async () => {
    const response = await get("http://alpha.test/sitemap.xml");
    expect(response.headers.get("content-type")).toContain("application/xml");
    const text = await response.text();
    expect(text).toContain("<loc>http://alpha.test/</loc>");
    expect(text).toContain("<loc>http://alpha.test/products/lamp</loc><lastmod>2026-02-03</lastmod>");
    expect(text).toContain("<loc>http://alpha.test/products/gear</loc>");
    expect(text).toContain("<loc>http://alpha.test/collections/lighting</loc>");
    expect(text).toContain("<loc>http://alpha.test/collections/toys</loc>");
    expect(text).toContain("<loc>http://alpha.test/policies/returns</loc>");
    for (const hidden of ["beta-only", "drafty", "old", "kid", "plantish", "gapped"]) expect(text).not.toContain(`/products/${hidden}<`);

    const beta = await (await get("http://beta.test/sitemap.xml")).text();
    expect(beta).toContain("/products/beta-only");
    expect(beta).not.toContain("/products/gear");
    expect(beta).not.toContain("/collections/toys");
  });
});

describe("product image route (CT-01)", () => {
  async function put(key: string) {
    await env.MEDIA.put(key, new Uint8Array([137, 80, 78, 71]), { httpMetadata: { contentType: "image/png" } });
  }

  it("serves a live product's image with caching and answers a matching ETag with 304", async () => {
    await put("products/lamp/lamp-1.png");
    const response = await get("http://alpha.test/api/media/products/lamp/lamp-1.png");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("public, max-age=86400");
    const etag = response.headers.get("etag")!;
    expect(etag).toBeTruthy();
    await response.arrayBuffer();

    const again = await get("http://alpha.test/api/media/products/lamp/lamp-1.png", { "if-none-match": etag });
    expect(again.status).toBe(304);
  });

  it("does not serve drafts, unknown files or malformed names", async () => {
    await put("products/drafty/drafty-1.png");
    await put("products/lamp/stray.png");
    expect((await get("http://alpha.test/api/media/products/drafty/drafty-1.png")).status).toBe(404);
    expect((await get("http://alpha.test/api/media/products/lamp/stray.png")).status).toBe(404);
    expect((await get("http://alpha.test/api/media/products/lamp/lamp-2.png")).status).toBe(404); // on record, not in R2
    expect((await get("http://alpha.test/api/media/products/lamp/..%2Fsecret.png")).status).toBe(404);
    expect((await get("http://alpha.test/api/media/products/Lamp/lamp-1.png")).status).toBe(404);
  });
});
