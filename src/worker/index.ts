import { Hono } from "hono";
import { healthBody } from "../shared/health";
import { injectBrand } from "./brand/inline";
import { overrideAllowed, resolveBrand } from "./brand/resolve";
import { adminApi } from "./admin/api";
import { requireAccess } from "./admin/access";
import { catalogApi } from "./api/catalog";
import { devApi } from "./api/dev";
import { checkoutApi } from "./checkout/api";
import { ordersApi } from "./orders/api";
import { webhooks } from "./payments/webhook";
import { sitemapEntries } from "./catalog/repository";
import { media } from "./media";
import { robotsTxt, sitemapXml } from "./seo/feeds";
import { lookupPage } from "./seo/pages";
import { vendorWebhooks } from "./fulfillment/webhook";
import { syncTracking } from "./fulfillment/sync";
import { supportApi } from "./support/api";
import { cleanupPersonalData } from "./privacy/cleanup";
import { withSecurityHeaders } from "./security";
import { CLEANUP_CRON } from "../shared/privacy/retention.ts";
import { OrderWorkflow } from "./workflows/order-workflow";

const app = new Hono<{ Bindings: Env }>();

// Slice 11: every response, API and page alike, carries the security headers; pages also get the content
// security policy.
app.use("*", async (c, next) => {
  await next();
  c.res = withSecurityHeaders(c.res);
});

app.get("/api/health", (c) => c.json(healthBody()));
app.route("/api/media", media);
app.route("/api/catalog", catalogApi);
app.route("/api", checkoutApi);
app.route("/api/orders", ordersApi);
app.route("/api/support", supportApi);
app.route("/api/webhooks", webhooks);
app.route("/api/webhooks", vendorWebhooks);
app.route("/api/dev", devApi);
// AD-01: the back office API. Its Access check runs before any route. A Cloudflare Access bypass is
// set only for /api/webhooks/* (DEPLOY.md), never for this path.
app.route("/api/admin", adminApi);
// Unknown API paths are JSON 404s, never the HTML shell.
app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));

async function activeBrand(c: { env: Env; req: { raw: Request } }) {
  return resolveBrand(c.env.DB, c.req.raw, { allowOverride: overrideAllowed(c.env.APP_ENV) });
}

app.get("/robots.txt", (c) =>
  c.body(robotsTxt(new URL(c.req.url).origin), 200, { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" }),
);

app.get("/sitemap.xml", async (c) => {
  const brand = await activeBrand(c);
  let entries = { products: [], collections: [] } as Awaited<ReturnType<typeof sitemapEntries>>;
  try {
    entries = await sitemapEntries(c.env.DB, brand.slug);
  } catch (error) {
    console.error("sitemap lookup failed", { error: String(error) });
  }
  return c.body(sitemapXml(new URL(c.req.url).origin, brand, entries), 200, {
    "content-type": "application/xml; charset=utf-8",
    "cache-control": "public, max-age=3600",
    vary: "host",
  });
});

// AD-01: the back office page. The Access check runs first; the page is the admin bundle's own HTML, so it
// gets no brand inlined and no meta tags. Hash routing keeps every admin screen under /admin/.
app.use("/admin", requireAccess);
app.use("/admin/*", requireAccess);
async function adminPage(c: { env: Env; req: { raw: Request } }): Promise<Response> {
  const response = await c.env.ASSETS.fetch(c.req.raw);
  const page = new Response(response.body, response);
  page.headers.set("cache-control", "no-store");
  page.headers.set("x-robots-tag", "noindex");
  return page;
}
app.all("/admin/*", adminPage);
app.all("/admin", adminPage);

// Every other request is a page or a static file. Static files pass straight through;
// HTML gets the active brand inlined (BT-02).
app.all("*", async (c) => {
  // A browser that already has the page asks "has it changed?" (If-None-Match). The assets binding answers 304
  // with headers that cannot be changed, which made every revisit a 500 once the brand was inlined. The page
  // also differs by brand data, so a 304 on the bare shell would be wrong anyway: always fetch it whole.
  const headers = new Headers(c.req.raw.headers);
  headers.delete("if-none-match");
  headers.delete("if-modified-since");
  const response = await c.env.ASSETS.fetch(new Request(c.req.raw, { headers }));
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("text/html")) return response;

  const brand = await activeBrand(c);
  // CT-05: product and collection pages get their own meta tags and structured data.
  const page = await lookupPage(c.env.DB, brand, new URL(c.req.url));
  const branded = injectBrand(response, brand, page.kind === "found" ? page.meta : undefined);
  // The page differs by hostname (and by ?brand= outside production).
  branded.headers.set("vary", "host");
  if (page.kind === "missing") {
    // Crawlers get a real 404; the app still renders its not-found page.
    return new Response(branded.body, { status: 404, headers: branded.headers });
  }
  return branded;
});

export { OrderWorkflow };

// Slice 9: the cron trigger (wrangler.jsonc `triggers`) polls the API vendors for tracking every 30 minutes.
// Slice 11: the daily trigger deletes personal data that has outlived its retention period.
export default Object.assign(app, {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (controller.cron === CLEANUP_CRON) {
      ctx.waitUntil(
        cleanupPersonalData(env).then(
          (summary) => console.log("personal data cleanup", summary),
          (error) => console.error("personal data cleanup failed", { error: String(error) }),
        ),
      );
      return;
    }
    ctx.waitUntil(
      syncTracking(env).then(
        (summary) => console.log("tracking sync", summary),
        (error) => console.error("tracking sync failed", { error: String(error) }),
      ),
    );
  },
});
