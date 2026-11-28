import { Hono } from "hono";
import { z } from "zod";
import { brandAssetKey, parseBrandConfig } from "../../shared/brand/schema.ts";
import { clearBrandCache } from "../brand/resolve";
import type { AccessIdentity } from "./access";
import { storeImage } from "./images";
import { parseJsonObject } from "./util";

type App = { Bindings: Env; Variables: { admin: AccessIdentity } };

// AD-02, BT-01: the brand editor. A brand is its BrandConfig JSON, validated by the same Zod schema the
// storefront reads it with, so a saved brand can never be one the site would refuse (BT-05).
export const adminBrands = new Hono<App>();

interface BrandRow {
  slug: string;
  hostnames: string;
  config: string;
  updated_at: string;
}

function view(row: BrandRow) {
  const config = parseJsonObject(row.config);
  const parsed = parseBrandConfig(config);
  return {
    id: row.slug,
    slug: row.slug,
    name: typeof config.name === "string" ? config.name : row.slug,
    hostnames: JSON.parse(row.hostnames) as string[],
    updatedAt: row.updated_at,
    valid: parsed.ok,
    issues: parsed.ok ? [] : parsed.issues,
    config,
  };
}

adminBrands.get("/", async (c) => {
  const rows = await c.env.DB.prepare("SELECT slug, hostnames, config, updated_at FROM brands ORDER BY slug").all<BrandRow>();
  return c.json({ total: rows.results.length, data: rows.results.map((r) => ({ ...view(r), config: undefined })) });
});

adminBrands.get("/:slug", async (c) => {
  const row = await c.env.DB.prepare("SELECT slug, hostnames, config, updated_at FROM brands WHERE slug = ?1").bind(c.req.param("slug")).first<BrandRow>();
  return row ? c.json({ data: view(row) }) : c.json({ error: "not_found" }, 404);
});

const body = z.object({ config: z.unknown() });

async function write(env: Env, slug: string | null, input: unknown): Promise<{ status: 200 | 201 | 400 | 404 | 409; body: Record<string, unknown> }> {
  const outer = body.safeParse(input);
  if (!outer.success) return { status: 400, body: { error: "invalid_input", issues: [{ path: "config", message: "Send the brand as { config: {...} }" }] } };
  const parsed = parseBrandConfig(outer.data.config);
  if (!parsed.ok) return { status: 400, body: { error: "invalid_input", issues: parsed.issues.map((message) => ({ path: "config", message })) } };
  const brand = parsed.brand;
  if (slug !== null && brand.slug !== slug) return { status: 400, body: { error: "invalid_input", issues: [{ path: "slug", message: "The slug cannot change: orders, products and assets use it." }] } };

  const exists = await env.DB.prepare("SELECT 1 AS x FROM brands WHERE slug = ?1").bind(brand.slug).first();
  if (slug === null && exists) return { status: 409, body: { error: "exists", message: "A brand with this slug already exists." } };
  if (slug !== null && !exists) return { status: 404, body: { error: "not_found" } };

  // A hostname belongs to one brand: the Worker finds the brand by it (BT-02).
  const others = await env.DB.prepare("SELECT slug, hostnames FROM brands WHERE slug != ?1").bind(brand.slug).all<{ slug: string; hostnames: string }>();
  for (const other of others.results) {
    const taken = (JSON.parse(other.hostnames) as string[]).filter((h) => brand.hostnames.includes(h));
    if (taken.length > 0) return { status: 409, body: { error: "hostname_taken", message: `${taken.join(", ")} already belongs to the brand ${other.slug}.` } };
  }
  // The order prefix makes order numbers unique across brands.
  for (const row of (await env.DB.prepare("SELECT slug, config FROM brands WHERE slug != ?1").bind(brand.slug).all<{ slug: string; config: string }>()).results) {
    if (parseJsonObject(row.config).orderPrefix === brand.orderPrefix) return { status: 409, body: { error: "prefix_taken", message: `The order prefix ${brand.orderPrefix} already belongs to the brand ${row.slug}.` } };
  }
  await env.DB
    .prepare(
      `INSERT INTO brands (slug, hostnames, config, updated_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(slug) DO UPDATE SET hostnames = excluded.hostnames, config = excluded.config, updated_at = excluded.updated_at`,
    )
    .bind(brand.slug, JSON.stringify(brand.hostnames), JSON.stringify(brand), new Date().toISOString())
    .run();
  // The storefront keeps a brand for a minute; this isolate's copy goes now, others expire on their own.
  clearBrandCache();
  const row = (await env.DB.prepare("SELECT slug, hostnames, config, updated_at FROM brands WHERE slug = ?1").bind(brand.slug).first<BrandRow>())!;
  return { status: slug === null ? 201 : 200, body: { data: view(row) } };
}

adminBrands.post("/", async (c) => {
  const out = await write(c.env, null, await c.req.json().catch(() => null));
  return c.json(out.body, out.status);
});

adminBrands.put("/:slug", async (c) => {
  const out = await write(c.env, c.req.param("slug"), await c.req.json().catch(() => null));
  return c.json(out.body, out.status);
});

// Logo and favicon go to R2 at brands/<slug>/<file>. The editor then names the file in the brand's assets.
adminBrands.post("/:slug/assets", async (c) => {
  const slug = c.req.param("slug");
  if (!(await c.env.DB.prepare("SELECT 1 AS x FROM brands WHERE slug = ?1").bind(slug).first())) return c.json({ error: "not_found" }, 404);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return c.json({ error: "invalid_input", issues: [{ path: "file", message: "Choose an image file." }] }, 400);
  // Brand assets are replaced by name, so no name is reserved.
  const stored = await storeImage(file, new Set(), (name) => brandAssetKey(slug, name), c.env.MEDIA);
  if (!stored.ok) return c.json({ error: "invalid_input", issues: [{ path: "file", message: stored.message }] }, 400);
  return c.json({ data: { file: stored.file, url: `/api/admin/media/brands/${slug}/${stored.file}` } }, 201);
});
