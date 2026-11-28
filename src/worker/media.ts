import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { createDb } from "../db/client";
import { productImages, products } from "../db/schema";
import { brandAssetKey } from "../shared/brand/schema.ts";
import { productImageKey } from "../shared/catalog/types.ts";

// Serves brand assets (logo, favicon) and product images (CT-01) from R2 with caching.

const CONTENT_TYPES: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  webp: "image/webp",
  jpg: "image/jpeg",
};

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FILE = /^[a-z0-9][a-z0-9._-]*\.(svg|png|webp|jpg)$/;

export const media = new Hono<{ Bindings: Env }>();

function mediaResponse(request: Request, object: R2ObjectBody, file: string, maxAge: number): Response {
  const extension = file.split(".").pop() ?? "";
  const headers = new Headers({
    "content-type": CONTENT_TYPES[extension] ?? "application/octet-stream",
    "cache-control": `public, max-age=${maxAge}`,
    etag: object.httpEtag,
    "x-content-type-options": "nosniff",
    // An SVG opened directly must not run script.
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  });
  if (request.headers.get("if-none-match") === object.httpEtag) {
    object.body.cancel().catch(() => {});
    return new Response(null, { status: 304, headers });
  }
  return new Response(object.body, { headers });
}

media.get("/brands/:slug/:file", async (c) => {
  const { slug, file } = c.req.param();
  if (!SLUG.test(slug) || !FILE.test(file)) return c.notFound();
  const object = await c.env.MEDIA.get(brandAssetKey(slug, file));
  if (!object) return c.notFound();
  return mediaResponse(c.req.raw, object, file, 3600);
});

// Product images are served only while the product is live and the file is on record,
// so drafts and retired products do not leak through guessed URLs.
media.get("/products/:slug/:file", async (c) => {
  const { slug, file } = c.req.param();
  if (!SLUG.test(slug) || !FILE.test(file)) return c.notFound();
  const db = createDb(c.env.DB);
  const known = await db
    .select({ id: productImages.id })
    .from(productImages)
    .innerJoin(products, eq(products.id, productImages.productId))
    .where(and(eq(products.slug, slug), eq(products.status, "live"), eq(productImages.file, file)))
    .limit(1);
  if (known.length === 0) return c.notFound();
  const object = await c.env.MEDIA.get(productImageKey(slug, file));
  if (!object) return c.notFound();
  return mediaResponse(c.req.raw, object, file, 86400);
});
