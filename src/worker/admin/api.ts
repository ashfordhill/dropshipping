import { Hono } from "hono";
import { brandAssetKey } from "../../shared/brand/schema.ts";
import { productImageKey } from "../../shared/catalog/types.ts";
import { issuePhotoKey } from "../../shared/support/schemas.ts";
import { candidatePhotoKey } from "../../shared/sourcing/candidate.ts";
import { requireAccess, type AccessIdentity } from "./access";
import { adminBrands } from "./brands";
import { adminCandidates } from "./candidates";
import { adminOrders } from "./orders";
import { adminProducts } from "./products";
import { adminMessages } from "./messages";
import { adminTasks } from "./tasks";
import { adminOffers, adminVendors } from "./vendors";

// AD-01, AD-02: everything under /api/admin. The Access check runs first, for every route.
export const adminApi = new Hono<{ Bindings: Env; Variables: { admin: AccessIdentity } }>();

adminApi.use("*", requireAccess);

adminApi.get("/me", (c) => c.json({ email: c.get("admin").email, via: c.get("admin").via, appEnv: c.env.APP_ENV ?? "production" }));

adminApi.route("/orders", adminOrders);
adminApi.route("/tasks", adminTasks);
adminApi.route("/messages", adminMessages);
adminApi.route("/products", adminProducts);
adminApi.route("/vendors", adminVendors);
adminApi.route("/offers", adminOffers);
adminApi.route("/brands", adminBrands);
adminApi.route("/candidates", adminCandidates);

// Choices for the product form.
adminApi.get("/collections", async (c) => {
  const rows = await c.env.DB.prepare("SELECT slug, title FROM collections ORDER BY position, slug").all<{ slug: string; title: string }>();
  return c.json({ total: rows.results.length, data: rows.results.map((r) => ({ id: r.slug, title: r.title })) });
});
adminApi.get("/shipping-profiles", async (c) => {
  const rows = await c.env.DB.prepare("SELECT id, name, handling_days_max AS handling, transit_days_max AS transit FROM shipping_profiles ORDER BY id").all<{ id: string; name: string; handling: number; transit: number }>();
  return c.json({ total: rows.results.length, data: rows.results.map((r) => ({ id: r.id, name: `${r.name} (ships in up to ${r.handling} days, arrives in up to ${r.transit} more)` })) });
});

const CONTENT_TYPES: Record<string, string> = { svg: "image/svg+xml", png: "image/png", webp: "image/webp", jpg: "image/jpeg" };
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FILE = /^[a-z0-9][a-z0-9._-]*\.(svg|png|webp|jpg)$/;

// Images for the editors, including a draft's, which the public media route does not serve.
adminApi.get("/media/:kind/:slug/:file", async (c) => {
  const { kind, slug, file } = c.req.param();
  if ((kind !== "products" && kind !== "brands" && kind !== "candidates" && kind !== "issues") || !SLUG.test(slug) || !FILE.test(file)) return c.json({ error: "not_found" }, 404);
  const object = await c.env.MEDIA.get(kind === "products" ? productImageKey(slug, file) : kind === "issues" ? issuePhotoKey(slug, file) : kind === "candidates" ? candidatePhotoKey(slug, file) : brandAssetKey(slug, file));
  if (!object) return c.json({ error: "not_found" }, 404);
  return new Response(object.body, {
    headers: {
      "content-type": CONTENT_TYPES[file.split(".").pop() ?? ""] ?? "application/octet-stream",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
});
