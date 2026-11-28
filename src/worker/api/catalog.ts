import { Hono } from "hono";
import { overrideAllowed, resolveBrand } from "../brand/resolve";
import { getCollection, getProduct, productsBySlugs, searchProducts } from "../catalog/repository";

// Read-only catalog API for the storefront. Every route is scoped to the active brand
// (hostname, or `?brand=` outside production), so a brand only sees what is visible to it (CT-01).

export const catalogApi = new Hono<{ Bindings: Env }>();

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

async function activeBrandSlug(env: Env, request: Request): Promise<string> {
  const brand = await resolveBrand(env.DB, request, { allowOverride: overrideAllowed(env.APP_ENV) });
  return brand.slug;
}

// The delivery window depends on today's date, so responses are not cached.
catalogApi.use("*", async (c, next) => {
  await next();
  c.header("cache-control", "no-store");
  c.header("vary", "host");
});

catalogApi.get("/products", async (c) => {
  const slugs = (c.req.query("slugs") ?? "").split(",").filter((s) => SLUG.test(s));
  return c.json({ products: await productsBySlugs(c.env.DB, await activeBrandSlug(c.env, c.req.raw), slugs) });
});

catalogApi.get("/products/:slug", async (c) => {
  const slug = c.req.param("slug");
  if (!SLUG.test(slug)) return c.json({ error: "not_found" }, 404);
  const product = await getProduct(c.env.DB, await activeBrandSlug(c.env, c.req.raw), slug);
  return product ? c.json(product) : c.json({ error: "not_found" }, 404);
});

catalogApi.get("/collections/:slug", async (c) => {
  const slug = c.req.param("slug");
  if (!SLUG.test(slug)) return c.json({ error: "not_found" }, 404);
  const collection = await getCollection(c.env.DB, await activeBrandSlug(c.env, c.req.raw), slug);
  return collection ? c.json(collection) : c.json({ error: "not_found" }, 404);
});

catalogApi.get("/search", async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  return c.json({ query: q, products: await searchProducts(c.env.DB, await activeBrandSlug(c.env, c.req.raw), q) });
});
