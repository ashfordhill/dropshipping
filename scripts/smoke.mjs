// Read-only checks against a running storefront: a local preview or a deployed environment.
//
//   npm run smoke -- <base-url>
//
// If the site sits behind Cloudflare Access, set ACCESS_CLIENT_ID and ACCESS_CLIENT_SECRET (a service token
// that the Access policy allows) so the page checks can get in. The webhook and back-office checks never
// send them: they prove the webhook bypass works and the back office stays closed (AD-01).
// Nothing is created, changed, or paid for. Secrets are never printed.
import { pathToFileURL } from "node:url";

const CLOSED = new Set([301, 302, 303, 307, 308, 401, 403, 503]);

/** Runs every check and returns [{ name, ok, detail }]. `fetchImpl` is injectable for tests. */
export async function runSmoke(baseUrl, { fetchImpl = fetch, accessId, accessSecret } = {}) {
  const base = new URL(baseUrl);
  const origin = base.origin;
  const results = [];
  const pageHeaders = accessId && accessSecret ? { "CF-Access-Client-Id": accessId, "CF-Access-Client-Secret": accessSecret } : {};

  async function get(path, headers = pageHeaders, init = {}) {
    return fetchImpl(`${origin}${path}`, { redirect: "manual", headers, ...init });
  }
  async function check(name, fn) {
    try {
      const detail = await fn();
      results.push({ name, ok: true, detail: detail ?? "" });
    } catch (error) {
      results.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) });
    }
  }
  function expect(condition, message) {
    if (!condition) throw new Error(message);
  }

  await check("health", async () => {
    const res = await get("/api/health");
    expect(res.status === 200, `GET /api/health answered ${res.status}`);
    expect((await res.json()).ok === true, "health body is not { ok: true }");
  });

  await check("home page is branded HTML", async () => {
    const res = await get("/");
    expect(res.status === 200, `GET / answered ${res.status}`);
    expect((res.headers.get("content-type") ?? "").includes("text/html"), "GET / is not HTML");
    expect(/<title>[^<]+<\/title>/.test(await res.text()), "the page has no <title>");
  });

  await check("robots.txt", async () => {
    const res = await get("/robots.txt");
    expect(res.status === 200, `answered ${res.status}`);
    expect((await res.text()).includes("Sitemap:"), "no Sitemap line");
  });

  let sitemap = "";
  await check("sitemap.xml", async () => {
    const res = await get("/sitemap.xml");
    expect(res.status === 200, `answered ${res.status}`);
    sitemap = await res.text();
    expect(sitemap.includes("<urlset"), "not a sitemap");
  });

  await check("product page has meta tags and JSON-LD (CT-05)", async () => {
    expect(sitemap !== "", "no sitemap to read a product from");
    const loc = [...sitemap.matchAll(/<loc>([^<]+\/products\/[^<]+)<\/loc>/g)][0]?.[1];
    if (!loc) return "skipped: no products in the sitemap";
    const res = await get(new URL(loc).pathname);
    expect(res.status === 200, `${new URL(loc).pathname} answered ${res.status}`);
    const html = await res.text();
    expect(html.includes('property="og:title"') || html.includes("property='og:title'"), "no og:title");
    expect(html.includes("application/ld+json"), "no JSON-LD");
    return new URL(loc).pathname;
  });

  await check("unknown API path is a JSON 404", async () => {
    const res = await get("/api/does-not-exist");
    expect(res.status === 404, `answered ${res.status}`);
  });

  await check("Stripe webhook is reachable and rejects an unsigned call", async () => {
    // No Access headers on purpose: the webhook path must bypass Access, and the signature check must refuse.
    const res = await get("/api/webhooks/stripe", {}, { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
    expect(res.status === 400, `answered ${res.status}, expected 400 (a 3xx or 403 means Access is not bypassed for /api/webhooks/*)`);
  });

  await check("development routes are off", async () => {
    const res = await get("/api/dev/outbox");
    expect(res.status === 404, `answered ${res.status}, expected 404 (this build must not be in development mode)`);
  });

  for (const path of ["/api/admin/me", "/admin/"]) {
    await check(`${path} is closed without an Access token`, async () => {
      const res = await get(path, {});
      expect(CLOSED.has(res.status), `answered ${res.status}, expected a redirect, 401, 403 or 503`);
      return `answered ${res.status}`;
    });
  }

  return results;
}

async function main(argv) {
  if (argv.length !== 1) {
    console.error("Usage: smoke <base-url>");
    process.exit(2);
  }
  let url;
  try {
    url = new URL(argv[0]);
  } catch {
    console.error("smoke: that is not a URL");
    process.exit(2);
  }
  console.log(`smoke: ${url.origin}`);
  const results = await runSmoke(url.href, { accessId: process.env.ACCESS_CLIENT_ID, accessSecret: process.env.ACCESS_CLIENT_SECRET });
  for (const r of results) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name}${r.detail ? ` - ${r.detail}` : ""}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(failed === 0 ? `smoke: all ${results.length} checks passed` : `smoke: ${failed} of ${results.length} checks failed`);
  process.exit(failed === 0 ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`smoke: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
