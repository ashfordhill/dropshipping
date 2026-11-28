import { Hono } from "hono";
import { productImageKey, productImageUrl } from "../../shared/catalog/types.ts";
import { imageAltInput, productInput } from "../../shared/admin/schemas.ts";
import { canPublish } from "../../shared/compliance/index.ts";
import type { AccessIdentity } from "./access";
import { storeImage } from "./images";
import { likeTerm, listParams, sortColumn, str, zodIssues } from "./util";

type App = { Bindings: Env; Variables: { admin: AccessIdentity } };

// AD-02, CT-01, CT-03: the product editor. Saving a draft never needs complete compliance data; making a
// product live runs the one publish gate (`canPublish`) and refuses with its messages.
export const adminProducts = new Hono<App>();

interface ProductRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  status: string;
  shipping_profile_id: string;
  variant_label: string;
  age_grade_min: number | null;
  batteries: string | null;
  magnets: number | null;
  small_parts: number | null;
  contains_plant_material: number | null;
  cpsc_regulated: number | null;
  cpc_file: string | null;
  hs_code: string | null;
  country_of_origin: string | null;
  updated_at: string;
}

const bool = (v: number | null) => (v === null ? null : v === 1);

async function loadProduct(env: Env, id: string) {
  const row = await env.DB.prepare("SELECT * FROM products WHERE id = ?1").bind(id).first<ProductRow>();
  if (!row) return null;
  const [variants, images, brands, collections] = await Promise.all([
    env.DB.prepare("SELECT id, sku, title, price_cents, currency FROM variants WHERE product_id = ?1 ORDER BY position, id").bind(id).all<{ id: string; sku: string; title: string; price_cents: number; currency: string }>(),
    env.DB.prepare("SELECT id, file, alt FROM product_images WHERE product_id = ?1 ORDER BY position, id").bind(id).all<{ id: string; file: string; alt: string }>(),
    env.DB.prepare("SELECT brand_slug FROM brand_products WHERE product_id = ?1 ORDER BY brand_slug").bind(id).all<{ brand_slug: string }>(),
    env.DB.prepare("SELECT c.slug FROM product_collections pc JOIN collections c ON c.id = pc.collection_id WHERE pc.product_id = ?1 ORDER BY pc.position").bind(id).all<{ slug: string }>(),
  ]);
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    status: row.status,
    shippingProfileId: row.shipping_profile_id,
    variantLabel: row.variant_label,
    ageGradeMin: row.age_grade_min,
    batteries: row.batteries,
    magnets: bool(row.magnets),
    smallParts: bool(row.small_parts),
    containsPlantMaterial: bool(row.contains_plant_material),
    cpscRegulated: bool(row.cpsc_regulated),
    cpcFile: row.cpc_file,
    hsCode: row.hs_code,
    countryOfOrigin: row.country_of_origin,
    updatedAt: row.updated_at,
    variants: variants.results.map((v) => ({ id: v.id, sku: v.sku, title: v.title, priceCents: v.price_cents, currency: v.currency })),
    images: images.results.map((i) => ({ id: i.id, file: i.file, alt: i.alt, url: `/api/admin/media/products/${row.slug}/${i.file}`, publicUrl: productImageUrl(row.slug, i.file) })),
    brands: brands.results.map((b) => b.brand_slug),
    collections: collections.results.map((c) => c.slug),
  };
}

adminProducts.get("/", async (c) => {
  const p = listParams(c);
  const where: string[] = [];
  const binds: unknown[] = [];
  const status = str(p.filter.status);
  if (status) (where.push(`p.status = ?${binds.length + 1}`), binds.push(status));
  const q = str(p.filter.q);
  if (q) (where.push(`(p.title LIKE ?${binds.length + 1} ESCAPE '\\' OR p.slug LIKE ?${binds.length + 1} ESCAPE '\\')`), binds.push(likeTerm(q)));
  const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const sort = sortColumn(p.sort, { title: "p.title", status: "p.status", updatedAt: "p.updated_at", slug: "p.slug" }, "p.title");
  const total = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM products p ${clause}`).bind(...binds).first<{ n: number }>();
  const rows = await c.env.DB
    .prepare(
      `SELECT p.id, p.slug, p.title, p.status, p.updated_at,
        (SELECT COUNT(*) FROM variants v WHERE v.product_id = p.id) AS variants,
        (SELECT MIN(price_cents) FROM variants v WHERE v.product_id = p.id) AS from_cents
       FROM products p ${clause} ORDER BY ${sort} ${p.sort && p.order === "DESC" ? "DESC" : "ASC"}, p.id LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`,
    )
    .bind(...binds, p.perPage, (p.page - 1) * p.perPage)
    .all<{ id: string; slug: string; title: string; status: string; updated_at: string; variants: number; from_cents: number | null }>();
  return c.json({ total: total?.n ?? 0, data: rows.results.map((r) => ({ id: r.id, slug: r.slug, title: r.title, status: r.status, updatedAt: r.updated_at, variants: r.variants, fromCents: r.from_cents })) });
});

adminProducts.get("/:id", async (c) => {
  const product = await loadProduct(c.env, c.req.param("id"));
  return product ? c.json({ data: product }) : c.json({ error: "not_found" }, 404);
});

/** Checks everything the form cannot, then writes the product, its variants and its links in one batch. */
export async function saveProduct(env: Env, id: string | null, body: unknown): Promise<{ status: 200 | 201 | 400 | 404 | 409 | 422; body: Record<string, unknown> }> {
  const parsed = productInput.safeParse(body);
  if (!parsed.success) return { status: 400, body: { error: "invalid_input", issues: zodIssues(parsed.error) } };
  const p = parsed.data;
  const issues: { path: string; message: string }[] = [];

  // CT-03: the one publish gate. Drafts and retired products are saved as they are.
  if (p.status === "live") {
    const decision = canPublish({ ageGradeMin: p.ageGradeMin, batteries: p.batteries, magnets: p.magnets, smallParts: p.smallParts, containsPlantMaterial: p.containsPlantMaterial, cpscRegulated: p.cpscRegulated, cpcFile: p.cpcFile, hsCode: p.hsCode, countryOfOrigin: p.countryOfOrigin });
    if (!decision.ok) return { status: 422, body: { error: "publish_blocked", message: "This product cannot go live yet.", blockers: decision.blockers } };
  }

  const productId = id ?? p.slug;
  const existing = await env.DB.prepare("SELECT id, slug FROM products WHERE id = ?1").bind(productId).first<{ id: string; slug: string }>();
  if (id && !existing) return { status: 404, body: { error: "not_found" } };
  if (!id && existing) return { status: 409, body: { error: "exists", message: "A product with this slug already exists." } };
  if (id && existing && existing.slug !== p.slug) issues.push({ path: "slug", message: "The slug cannot change after a product is created: its images and links use it." });

  const profile = await env.DB.prepare("SELECT 1 AS x FROM shipping_profiles WHERE id = ?1").bind(p.shippingProfileId).first();
  if (!profile) issues.push({ path: "shippingProfileId", message: "That shipping profile does not exist." });
  for (const slug of p.brands) {
    if (!(await env.DB.prepare("SELECT 1 AS x FROM brands WHERE slug = ?1").bind(slug).first())) issues.push({ path: "brands", message: `Brand ${slug} does not exist.` });
  }
  for (const slug of p.collections) {
    if (!(await env.DB.prepare("SELECT 1 AS x FROM collections WHERE slug = ?1").bind(slug).first())) issues.push({ path: "collections", message: `Collection ${slug} does not exist.` });
  }
  const skus = new Set<string>();
  for (const [i, v] of p.variants.entries()) {
    if (skus.has(v.sku)) issues.push({ path: `variants.${i}.sku`, message: "SKUs must be different." });
    skus.add(v.sku);
  }
  // A variant that is gone from the form is deleted, unless a vendor offer still points at it.
  const keep = new Set(p.variants.map((v) => v.id).filter((x): x is string => Boolean(x)));
  const current = id ? (await env.DB.prepare("SELECT id FROM variants WHERE product_id = ?1").bind(productId).all<{ id: string }>()).results : [];
  const removed = current.filter((v) => !keep.has(v.id));
  for (const v of removed) {
    if (await env.DB.prepare("SELECT 1 AS x FROM vendor_offers WHERE variant_id = ?1 LIMIT 1").bind(v.id).first()) issues.push({ path: "variants", message: `Variant ${v.id} has vendor offers. Remove the offers first.` });
  }
  // A variant id that already belongs to another product cannot be claimed.
  for (const v of p.variants) {
    const vid = v.id ?? v.sku;
    const sku = await env.DB.prepare("SELECT id FROM variants WHERE sku = ?1").bind(v.sku).first<{ id: string }>();
    if (sku && sku.id !== vid) {
      issues.push({ path: "variants", message: `SKU ${v.sku} is used by another variant.` });
      continue;
    }
    const owner = await env.DB.prepare("SELECT product_id FROM variants WHERE id = ?1").bind(vid).first<{ product_id: string }>();
    if (owner && owner.product_id !== productId) issues.push({ path: "variants", message: `SKU ${v.sku} is used by another variant.` });
  }
  if (issues.length > 0) return { status: 400, body: { error: "invalid_input", issues } };

  const now = new Date().toISOString();
  const db = env.DB;
  const statements: D1PreparedStatement[] = [];
  if (!existing) {
    statements.push(
      db
        .prepare(
          `INSERT INTO products (id, slug, title, description, status, shipping_profile_id, variant_label, age_grade_min, batteries, magnets, small_parts, contains_plant_material, cpsc_regulated, cpc_file, hs_code, country_of_origin, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?17)`,
        )
        .bind(productId, p.slug, p.title, p.description, p.status, p.shippingProfileId, p.variantLabel, p.ageGradeMin, p.batteries, flag(p.magnets), flag(p.smallParts), flag(p.containsPlantMaterial), flag(p.cpscRegulated), p.cpcFile, p.hsCode, p.countryOfOrigin, now),
    );
  } else {
    statements.push(
      db
        .prepare(
          `UPDATE products SET title = ?2, description = ?3, status = ?4, shipping_profile_id = ?5, variant_label = ?6, age_grade_min = ?7, batteries = ?8, magnets = ?9, small_parts = ?10,
             contains_plant_material = ?11, cpsc_regulated = ?12, cpc_file = ?13, hs_code = ?14, country_of_origin = ?15, updated_at = ?16 WHERE id = ?1`,
        )
        .bind(productId, p.title, p.description, p.status, p.shippingProfileId, p.variantLabel, p.ageGradeMin, p.batteries, flag(p.magnets), flag(p.smallParts), flag(p.containsPlantMaterial), flag(p.cpscRegulated), p.cpcFile, p.hsCode, p.countryOfOrigin, now),
    );
  }
  for (const v of removed) statements.push(db.prepare("DELETE FROM variants WHERE id = ?1").bind(v.id));
  p.variants.forEach((v, position) => {
    statements.push(
      db
        .prepare(
          `INSERT INTO variants (id, product_id, sku, title, price_cents, currency, position) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
           ON CONFLICT(id) DO UPDATE SET sku = excluded.sku, title = excluded.title, price_cents = excluded.price_cents, currency = excluded.currency, position = excluded.position`,
        )
        .bind(v.id ?? v.sku, productId, v.sku, v.title, v.priceCents, v.currency, position),
    );
  });
  statements.push(db.prepare("DELETE FROM brand_products WHERE product_id = ?1").bind(productId));
  for (const slug of new Set(p.brands)) statements.push(db.prepare("INSERT INTO brand_products (brand_slug, product_id) VALUES (?1, ?2)").bind(slug, productId));
  statements.push(db.prepare("DELETE FROM product_collections WHERE product_id = ?1").bind(productId));
  [...new Set(p.collections)].forEach((slug, position) => {
    statements.push(db.prepare("INSERT INTO product_collections (product_id, collection_id, position) SELECT ?1, id, ?3 FROM collections WHERE slug = ?2").bind(productId, slug, position));
  });
  await db.batch(statements);
  return { status: existing ? 200 : 201, body: { data: await loadProduct(env, productId) } };
}

const flag = (v: boolean | null) => (v === null ? null : v ? 1 : 0);

adminProducts.post("/", async (c) => {
  const out = await saveProduct(c.env, null, await c.req.json().catch(() => null));
  return c.json(out.body, out.status);
});

adminProducts.put("/:id", async (c) => {
  const out = await saveProduct(c.env, c.req.param("id"), await c.req.json().catch(() => null));
  return c.json(out.body, out.status);
});

// Retire instead of delete: orders and fulfillments keep pointing at what was sold.
adminProducts.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const sold = await c.env.DB.prepare("SELECT 1 AS x FROM order_items i JOIN variants v ON v.id = i.variant_id WHERE v.product_id = ?1 LIMIT 1").bind(id).first();
  if (sold) return c.json({ error: "in_use", message: "This product has been ordered. Set it to retired instead of deleting it." }, 409);
  const offers = await c.env.DB.prepare("SELECT 1 AS x FROM vendor_offers o JOIN variants v ON v.id = o.variant_id WHERE v.product_id = ?1 LIMIT 1").bind(id).first();
  if (offers) return c.json({ error: "in_use", message: "This product has vendor offers. Remove them first, or retire the product." }, 409);
  const row = await c.env.DB.prepare("SELECT slug FROM products WHERE id = ?1").bind(id).first<{ slug: string }>();
  if (!row) return c.json({ error: "not_found" }, 404);
  const images = await c.env.DB.prepare("SELECT file FROM product_images WHERE product_id = ?1").bind(id).all<{ file: string }>();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM product_images WHERE product_id = ?1").bind(id),
    c.env.DB.prepare("DELETE FROM product_collections WHERE product_id = ?1").bind(id),
    c.env.DB.prepare("DELETE FROM brand_products WHERE product_id = ?1").bind(id),
    c.env.DB.prepare("DELETE FROM variants WHERE product_id = ?1").bind(id),
    c.env.DB.prepare("DELETE FROM products WHERE id = ?1").bind(id),
  ]);
  for (const image of images.results) await c.env.MEDIA.delete(productImageKey(row.slug, image.file));
  return c.json({ data: { id } });
});

// Image upload to R2 (CT-01). The file goes to products/<slug>/<file>; the row makes it public once the product is live.
adminProducts.post("/:id/images", async (c) => {
  const id = c.req.param("id");
  const product = await c.env.DB.prepare("SELECT slug FROM products WHERE id = ?1").bind(id).first<{ slug: string }>();
  if (!product) return c.json({ error: "not_found" }, 404);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  const alt = imageAltInput.safeParse(form?.get("alt"));
  if (!form || !(file instanceof File)) return c.json({ error: "invalid_input", issues: [{ path: "file", message: "Choose an image file." }] }, 400);
  if (!alt.success) return c.json({ error: "invalid_input", issues: [{ path: "alt", message: alt.error.issues[0]?.message ?? "Describe the picture." }] }, 400);
  const taken = new Set((await c.env.DB.prepare("SELECT file FROM product_images WHERE product_id = ?1").bind(id).all<{ file: string }>()).results.map((r) => r.file));
  const stored = await storeImage(file, taken, (name) => productImageKey(product.slug, name), c.env.MEDIA);
  if (!stored.ok) return c.json({ error: "invalid_input", issues: [{ path: "file", message: stored.message }] }, 400);
  const position = (await c.env.DB.prepare("SELECT COALESCE(MAX(position), -1) + 1 AS n FROM product_images WHERE product_id = ?1").bind(id).first<{ n: number }>())?.n ?? 0;
  const imageId = `${product.slug}/${stored.file}`;
  await c.env.DB.prepare("INSERT INTO product_images (id, product_id, file, alt, position) VALUES (?1, ?2, ?3, ?4, ?5)").bind(imageId, id, stored.file, alt.data, position).run();
  return c.json({ data: await loadProduct(c.env, id) }, 201);
});

adminProducts.delete("/:id/images/:imageId{.+}", async (c) => {
  const id = c.req.param("id");
  const imageId = c.req.param("imageId");
  const row = await c.env.DB.prepare("SELECT i.file, p.slug FROM product_images i JOIN products p ON p.id = i.product_id WHERE i.id = ?1 AND i.product_id = ?2").bind(imageId, id).first<{ file: string; slug: string }>();
  if (!row) return c.json({ error: "not_found" }, 404);
  await c.env.DB.prepare("DELETE FROM product_images WHERE id = ?1").bind(imageId).run();
  await c.env.MEDIA.delete(productImageKey(row.slug, row.file));
  return c.json({ data: await loadProduct(c.env, id) });
});
