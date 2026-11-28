import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs scripts without types
import { assertRealDatabaseId, checkBuiltConfig, cleanBuildEnv, confirmProduction, databaseIdFor, parseTargetArgs, readWranglerConfig } from "./lib/targets.mjs";
// @ts-expect-error plain .mjs script without types
import { wranglerTarget } from "./brand-push.mjs";
// @ts-expect-error plain .mjs script without types
import { runSmoke } from "./smoke.mjs";

const goodBuild = { name: "storefront-preview", vars: { APP_ENV: "production", PAYMENTS_MODE: "stripe" }, workers_dev: false, preview_urls: false };

describe("deploy targets", () => {
  it("accepts one environment and the known flags only", () => {
    expect(parseTargetArgs(["preview", "--dry-run"])).toEqual({ env: "preview", dryRun: true, yes: false });
    expect(parseTargetArgs(["production", "--yes"])).toEqual({ env: "production", dryRun: false, yes: true });
    expect(() => parseTargetArgs([])).toThrow(/Name one environment/);
    expect(() => parseTargetArgs(["staging"])).toThrow(/Name one environment/);
    expect(() => parseTargetArgs(["preview", "production"])).toThrow(/Name one environment/);
    expect(() => parseTargetArgs(["preview", "--force"])).toThrow(/Unknown option/);
  });

  it("refuses to deploy while the D1 id is still the placeholder", () => {
    const config = readWranglerConfig();
    expect(() => assertRealDatabaseId(config, "preview")).toThrow(/placeholder/);
    expect(() => assertRealDatabaseId(config, "production")).toThrow(/placeholder/);
    expect(databaseIdFor({ env: { preview: { d1_databases: [{ binding: "DB", database_id: "abc" }] } } }, "preview")).toBe("abc");
    expect(() => assertRealDatabaseId({ env: { preview: { d1_databases: [{ binding: "DB", database_id: "abc" }] } } }, "preview")).not.toThrow();
  });

  it("asks before production unless told to, and refuses without a terminal", async () => {
    await expect(confirmProduction("preview", {})).resolves.toBeUndefined();
    await expect(confirmProduction("production", { yes: true })).resolves.toBeUndefined();
    await expect(confirmProduction("production", { input: { isTTY: false } })).rejects.toThrow(/without a terminal/);
  });

  it("drops shell variables that would change what a build bakes in", () => {
    const { env, dropped } = cleanBuildEnv({ PATH: "/bin", APP_ENV: "development", PAYMENTS_MODE: "fake", OPERATOR_EMAIL: "x@example.test", CJ_API_KEY: "k", CJ_API_BASE: "http://127.0.0.1:1", TURNSTILE_SECRET_KEY: "t", TURNSTILE_API_BASE: "http://127.0.0.1:2" }, "production");
    expect(dropped.sort()).toEqual(["APP_ENV", "CJ_API_BASE", "CJ_API_KEY", "OPERATOR_EMAIL", "PAYMENTS_MODE", "TURNSTILE_API_BASE", "TURNSTILE_SECRET_KEY"]);
    expect(env).toEqual({ PATH: "/bin", CLOUDFLARE_ENV: "production" });
  });

  it("flags an unsafe built config", () => {
    expect(checkBuiltConfig(goodBuild, "preview")).toEqual([]);
    expect(checkBuiltConfig(goodBuild, "production")).toHaveLength(1);
    const bad = { ...goodBuild, vars: { APP_ENV: "development", PAYMENTS_MODE: "fake", OPERATOR_EMAIL: "x", CJ_API_KEY: "k", CJ_API_BASE: "http://127.0.0.1:1", TURNSTILE_SECRET_KEY: "t", TURNSTILE_API_BASE: "http://127.0.0.1:2" }, routes: [{ pattern: "x" }], workers_dev: true, preview_urls: true };
    expect(checkBuiltConfig(bad, "preview")).toHaveLength(10);
  });
});

describe("brand-push targets", () => {
  it("keeps local runs local and makes remote name an environment", () => {
    expect(wranglerTarget(["--local"]).args).toEqual(["--local"]);
    expect(wranglerTarget([]).remote).toBe(false);
    expect(wranglerTarget(["--remote", "--env=preview"])).toMatchObject({ remote: true, bucket: "storefront-media-preview", args: ["--remote", "-c", "wrangler.jsonc", "--env", "preview"] });
    expect(wranglerTarget(["--remote", "--env=production"]).bucket).toBe("storefront-media-production");
    expect(() => wranglerTarget(["--remote"])).toThrow(/--remote needs --env/);
    expect(() => wranglerTarget(["--remote", "--env=staging"])).toThrow(/--remote needs --env/);
    expect(() => wranglerTarget(["--env=preview"])).toThrow(/only for --remote/);
  });
});

function fakeSite(overrides: Record<string, Response | ((init?: RequestInit) => Response)> = {}) {
  const table: Record<string, Response | ((init?: RequestInit) => Response)> = {
    "GET /api/health": Response.json({ ok: true }),
    "GET /": new Response("<html><head><title>Demo</title></head></html>", { headers: { "content-type": "text/html" } }),
    "GET /robots.txt": new Response("Sitemap: https://x/sitemap.xml"),
    "GET /sitemap.xml": new Response('<urlset><url><loc>https://x/products/widget</loc></url></urlset>'),
    "GET /products/widget": new Response('<meta property="og:title" content="W"><script type="application/ld+json">{}</script>'),
    "GET /api/does-not-exist": Response.json({ error: "not_found" }, { status: 404 }),
    "POST /api/webhooks/stripe": Response.json({ error: "bad_signature" }, { status: 400 }),
    "GET /api/dev/outbox": Response.json({ error: "not_found" }, { status: 404 }),
    "GET /api/admin/me": new Response("no", { status: 503 }),
    "GET /admin/": new Response("no", { status: 302 }),
    ...overrides,
  };
  const seen: { key: string; headers: Headers }[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${new URL(url).pathname}`;
    seen.push({ key, headers: new Headers(init?.headers) });
    const hit = table[key];
    if (!hit) return new Response("missing", { status: 500 });
    return typeof hit === "function" ? hit(init) : hit.clone();
  };
  return { fetchImpl, seen };
}

describe("smoke", () => {
  it("passes against a healthy site", async () => {
    const { fetchImpl } = fakeSite();
    const results = await runSmoke("https://x.example/", { fetchImpl });
    expect(results.filter((r: { ok: boolean }) => !r.ok)).toEqual([]);
  });

  it("fails when the webhook is behind Access, the back office is open, or dev routes are on", async () => {
    const { fetchImpl } = fakeSite({
      "POST /api/webhooks/stripe": new Response("login", { status: 302 }),
      "GET /api/admin/me": Response.json({ email: "a" }),
      "GET /api/dev/outbox": Response.json({ messages: [] }),
    });
    const failed = (await runSmoke("https://x.example", { fetchImpl })).filter((r: { ok: boolean }) => !r.ok).map((r: { name: string }) => r.name);
    expect(failed).toEqual(["Stripe webhook is reachable and rejects an unsigned call", "development routes are off", "/api/admin/me is closed without an Access token"]);
  });

  it("sends the service token on page checks only, never on the webhook or back office", async () => {
    const { fetchImpl, seen } = fakeSite();
    await runSmoke("https://x.example", { fetchImpl, accessId: "id", accessSecret: "secret" });
    const withToken = seen.filter((s) => s.headers.has("cf-access-client-id")).map((s) => s.key);
    expect(withToken).toContain("GET /api/health");
    expect(withToken).not.toContain("POST /api/webhooks/stripe");
    expect(withToken).not.toContain("GET /api/admin/me");
    expect(withToken).not.toContain("GET /admin/");
  });

  it("reports an unreachable site as failures, not a crash", async () => {
    const results = await runSmoke("https://x.example", { fetchImpl: async () => { throw new Error("offline"); } });
    expect(results.every((r: { ok: boolean }) => !r.ok)).toBe(true);
  });
});
