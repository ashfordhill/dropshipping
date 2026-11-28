// Loads the made-up demo catalog from fixtures/products into the LOCAL database and R2.
//
//   npm run db:seed:catalog:local [-- --dry-run]
//
// Every product is validated, and a product marked live must pass the same publish gate
// the storefront enforces (CT-03), or the seed stops. Real catalog data never lives in
// this repository, so this script has no --remote mode.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { collectionFixture, productFixture, shippingProfileFixture } from "../src/shared/catalog/fixtures.ts";
import { productImageKey } from "../src/shared/catalog/types.ts";
import { canPublish } from "../src/shared/compliance/index.ts";

const vendorFixture = z.object({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  name: z.string().min(1).max(60),
  notes: z.string().max(200).default(""),
  // The mock adapter replays this scenario from fixtures/scenarios.
  scenario: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
});

const BUCKET = "storefront-media";

const q = (value) => (value === null || value === undefined ? "NULL" : typeof value === "number" ? String(value) : typeof value === "boolean" ? (value ? "1" : "0") : `'${String(value).replace(/'/g, "''")}'`);

function readJson(path, schema) {
  let data;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`${path} is missing or not valid JSON`);
  }
  const parsed = z.array(schema).safeParse(data);
  if (!parsed.success) {
    throw new Error(`${path} is invalid:\n  ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n  ")}`);
  }
  return parsed.data;
}

/** Reads and validates the fixture catalog. Throws with a readable message on any problem. */
export function buildCatalogPlan(dir = "fixtures/products", brandsDir = "fixtures/brands", now = new Date(), vendorsFile = "fixtures/vendors/vendors.json", scenariosDir = "fixtures/scenarios") {
  const root = resolve(dir);
  const profiles = readJson(join(root, "shipping-profiles.json"), shippingProfileFixture);
  const collections = readJson(join(root, "collections.json"), collectionFixture);
  const products = readJson(join(root, "products.json"), productFixture);
  const vendors = existsSync(vendorsFile) ? readJson(vendorsFile, vendorFixture) : [];
  const brandSlugs = existsSync(brandsDir) ? readdirSync(brandsDir) : null;

  const problems = [];
  const seenSlugs = new Set();
  const seenSkus = new Set();
  for (const product of products) {
    const at = `product ${product.slug}`;
    if (seenSlugs.has(product.slug)) problems.push(`${at}: duplicate slug`);
    seenSlugs.add(product.slug);
    if (!profiles.some((p) => p.id === product.shippingProfile)) problems.push(`${at}: unknown shipping profile ${product.shippingProfile}`);
    for (const c of product.collections) if (!collections.some((x) => x.slug === c)) problems.push(`${at}: unknown collection ${c}`);
    if (brandSlugs) for (const b of product.brands) if (!brandSlugs.includes(b)) problems.push(`${at}: unknown brand ${b}`);
    for (const v of product.variants) {
      if (seenSkus.has(v.sku)) problems.push(`${at}: duplicate SKU ${v.sku}`);
      seenSkus.add(v.sku);
    }
    for (const image of product.images) {
      if (!existsSync(join(root, "images", image.file))) problems.push(`${at}: image ${image.file} is missing from the fixtures`);
    }
    if (product.status === "live") {
      const decision = canPublish(product.compliance);
      if (!decision.ok) problems.push(`${at}: cannot be live. ${decision.blockers.map((b) => b.message).join(" ")}`);
    }
  }
  for (const vendor of vendors) {
    if (!existsSync(join(scenariosDir, `${vendor.scenario}.yaml`))) problems.push(`vendor ${vendor.id}: unknown scenario ${vendor.scenario}`);
  }
  if (problems.length > 0) throw new Error(`catalog fixtures are invalid:\n  ${problems.join("\n  ")}`);

  const stamp = now.toISOString();
  const sql = [];
  for (const table of ["vendor_offers", "vendors", "brand_products", "product_collections", "product_images", "variants", "products", "collections", "shipping_profiles"]) {
    sql.push(`DELETE FROM ${table};`);
  }
  for (const p of profiles) {
    sql.push(`INSERT INTO shipping_profiles (id, name, handling_days_min, handling_days_max, transit_days_min, transit_days_max) VALUES (${q(p.id)}, ${q(p.name)}, ${p.handlingDaysMin}, ${p.handlingDaysMax}, ${p.transitDaysMin}, ${p.transitDaysMax});`);
  }
  collections.forEach((c, index) => {
    sql.push(`INSERT INTO collections (id, slug, title, description, position) VALUES (${q(c.slug)}, ${q(c.slug)}, ${q(c.title)}, ${q(c.description)}, ${index});`);
  });
  const assets = [];
  for (const p of products) {
    const c = p.compliance;
    sql.push(
      `INSERT INTO products (id, slug, title, description, status, shipping_profile_id, variant_label, age_grade_min, batteries, magnets, small_parts, contains_plant_material, cpsc_regulated, cpc_file, hs_code, country_of_origin, created_at, updated_at) VALUES (` +
        [p.slug, p.slug, p.title, p.description, p.status, p.shippingProfile, p.variantLabel, c.ageGradeMin, c.batteries, c.magnets, c.smallParts, c.containsPlantMaterial, c.cpscRegulated, c.cpcFile, c.hsCode, c.countryOfOrigin, stamp, stamp].map(q).join(", ") +
        `);`,
    );
    p.variants.forEach((v, i) => {
      sql.push(`INSERT INTO variants (id, product_id, sku, title, price_cents, currency, position) VALUES (${q(v.sku)}, ${q(p.slug)}, ${q(v.sku)}, ${q(v.title)}, ${v.priceCents}, ${q(v.currency)}, ${i});`);
    });
    p.images.forEach((image, i) => {
      sql.push(`INSERT INTO product_images (id, product_id, file, alt, position) VALUES (${q(`${p.slug}/${image.file}`)}, ${q(p.slug)}, ${q(image.file)}, ${q(image.alt)}, ${i});`);
      assets.push({ key: productImageKey(p.slug, image.file), path: join(root, "images", image.file) });
    });
    p.collections.forEach((slug, i) => {
      sql.push(`INSERT INTO product_collections (product_id, collection_id, position) VALUES (${q(p.slug)}, ${q(slug)}, ${i});`);
    });
    for (const brand of p.brands) sql.push(`INSERT INTO brand_products (brand_slug, product_id) VALUES (${q(brand)}, ${q(p.slug)});`);
  }
  // Made-up vendors and one mock-adapter offer per vendor for every variant: the first vendor is the
  // primary offer, the next is the fallback. Cost is a made-up share of the price.
  vendors.forEach((vendor) => {
    sql.push(`INSERT INTO vendors (id, name, notes, active, created_at) VALUES (${q(vendor.id)}, ${q(vendor.name)}, ${q(vendor.notes)}, 1, ${q(stamp)});`);
  });
  for (const p of products) {
    for (const v of p.variants) {
      vendors.forEach((vendor, priority) => {
        const cost = Math.round(v.priceCents * (0.4 + 0.05 * priority));
        sql.push(
          `INSERT INTO vendor_offers (id, vendor_id, variant_id, priority, adapter, adapter_config, vendor_sku, cost_cents, currency, active) VALUES (${q(`${vendor.id}-${v.sku}`)}, ${q(vendor.id)}, ${q(v.sku)}, ${priority}, 'mock', ${q(JSON.stringify({ scenario: vendor.scenario }))}, ${q(v.sku)}, ${cost}, ${q(v.currency)}, 1);`,
        );
      });
    }
  }
  return { vendors: vendors.length, products: products.length, live: products.filter((p) => p.status === "live").length, sql: `${sql.join("\n")}\n`, assets };
}

function wrangler(args) {
  const result = spawnSync("npx", ["wrangler", ...args], { stdio: "inherit" });
  if (result.status !== 0) throw new Error(`wrangler ${args.slice(0, 2).join(" ")} failed`);
}

function main(argv) {
  const flags = argv.filter((a) => a.startsWith("--"));
  if (argv.length !== flags.length || flags.some((f) => !["--local", "--dry-run"].includes(f))) {
    console.error("Usage: catalog-seed [--local] [--dry-run]   (the demo catalog is local-only)");
    process.exit(2);
  }
  let plan;
  try {
    plan = buildCatalogPlan();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  console.log(`catalog-seed: ${plan.products} products (${plan.live} live), ${plan.vendors} vendors, ${plan.assets.length} images -> local`);
  if (flags.includes("--dry-run")) return;

  const tmp = mkdtempSync(join(tmpdir(), "catalog-seed-"));
  try {
    const sqlFile = join(tmp, "catalog.sql");
    writeFileSync(sqlFile, plan.sql);
    wrangler(["d1", "execute", "DB", "--local", `--file=${sqlFile}`, "--yes"]);
    for (const asset of plan.assets) {
      wrangler(["r2", "object", "put", `${BUCKET}/${asset.key}`, `--file=${asset.path}`, "--content-type=image/png", "--local"]);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
