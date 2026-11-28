import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without types
import { buildCatalogPlan } from "./catalog-seed.mjs";

let copy: string;
beforeEach(() => {
  copy = mkdtempSync(join(tmpdir(), "catalog-fixtures-"));
  cpSync("fixtures/products", copy, { recursive: true });
});
afterEach(() => rmSync(copy, { recursive: true, force: true }));

function edit(change: (products: any[]) => void) {
  const path = join(copy, "products.json");
  const products = JSON.parse(readFileSync(path, "utf8"));
  change(products);
  writeFileSync(path, JSON.stringify(products));
}

describe("demo catalog fixtures", () => {
  it("validates and covers about a dozen made-up products across both demo brands", () => {
    const plan = buildCatalogPlan();
    expect(plan.products).toBeGreaterThanOrEqual(12);
    expect(plan.live).toBeGreaterThanOrEqual(10);
    expect(plan.assets.length).toBeGreaterThan(plan.products);
    expect(plan.sql).toContain("INSERT INTO brand_products (brand_slug, product_id) VALUES ('demo',");
    expect(plan.sql).toContain("INSERT INTO brand_products (brand_slug, product_id) VALUES ('demo-alt',");
    // Every live product has stored images in R2 under its own slug.
    expect(plan.assets.every((a: { key: string }) => /^products\/[a-z0-9-]+\/[a-z0-9-]+\.png$/.test(a.key))).toBe(true);
  });

  it("gives every variant a primary and a fallback mock offer from made-up vendors", () => {
    const plan = buildCatalogPlan();
    expect(plan.vendors).toBe(2);
    const offers = plan.sql.split("\n").filter((l: string) => l.startsWith("INSERT INTO vendor_offers"));
    const variants = plan.sql.split("\n").filter((l: string) => l.startsWith("INSERT INTO variants")).length;
    expect(offers.length).toBe(variants * 2);
    expect(offers.every((l: string) => l.includes("'mock'"))).toBe(true);
    expect(offers.some((l: string) => l.includes(", 1, 'mock'"))).toBe(true);
  });

  it("keeps a draft and a retired product in the data so the gate has something to hide", () => {
    const products = JSON.parse(readFileSync("fixtures/products/products.json", "utf8")) as { status: string }[];
    expect(products.some((p) => p.status === "draft")).toBe(true);
    expect(products.some((p) => p.status === "retired")).toBe(true);
  });

  it("only uses brands that exist in fixtures/brands", () => {
    edit((products) => (products[0].brands = ["real-brand"]));
    expect(() => buildCatalogPlan(copy)).toThrow(/unknown brand real-brand/);
  });

  it("refuses to seed a live product that fails the publish gate (CT-03)", () => {
    edit((products) => {
      products[0].compliance.hsCode = null;
    });
    expect(() => buildCatalogPlan(copy)).toThrow(/cannot be live.*HS code is required/);
  });

  it("refuses a live children's product without a CPC and a live product with plant material", () => {
    edit((products) => (products[0].compliance.ageGradeMin = 10));
    expect(() => buildCatalogPlan(copy)).toThrow(/ages 12 and under need a CPC/);
    edit((products) => {
      products[0].compliance.ageGradeMin = 14;
      products[0].compliance.containsPlantMaterial = true;
    });
    expect(() => buildCatalogPlan(copy)).toThrow(/never be published/);
  });

  it("accepts the same incomplete data as a draft", () => {
    edit((products) => {
      products[0].status = "draft";
      products[0].compliance.hsCode = null;
    });
    expect(() => buildCatalogPlan(copy)).not.toThrow();
  });

  it("reports missing images, unknown collections and duplicate SKUs", () => {
    edit((products) => {
      products[0].images = [{ file: "nope-1.png", alt: "x" }];
      products[0].collections = ["nowhere"];
      products[1].variants[0].sku = products[0].variants[0].sku;
    });
    expect(() => buildCatalogPlan(copy)).toThrow(/unknown collection nowhere[\s\S]*nope-1\.png is missing[\s\S]*duplicate SKU/);
  });
});
