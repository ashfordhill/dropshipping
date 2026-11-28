import { env, exports } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import brandsMigration from "../../../migrations/0001_brands.sql?raw";
import { NEUTRAL_BRAND } from "../../shared/brand/neutral.ts";
import { type BrandConfig } from "../../shared/brand/schema.ts";
import app from "../index";
import { escapeJsonForScript } from "./inline";
import { clearBrandCache, overrideAllowed, resolveBrand } from "./resolve";

function makeBrand(slug: string, name: string, hostnames: string[], preset: "playful" | "clean" = "clean"): BrandConfig {
  return {
    ...NEUTRAL_BRAND,
    slug,
    name,
    hostnames,
    layoutPreset: preset,
    seo: { title: `${name} title`, description: `About ${name}` },
    assets: { logo: "logo.svg", favicon: "favicon.svg" },
    theme: { ...NEUTRAL_BRAND.theme, palette: { ...NEUTRAL_BRAND.theme.palette, background: preset === "playful" ? "#fff8e7" : "#ffffff" } },
  };
}

async function insert(slug: string, hostnames: string[], config: string) {
  await env.DB.prepare("INSERT OR REPLACE INTO brands (slug, hostnames, config, updated_at) VALUES (?1, ?2, ?3, ?4)")
    .bind(slug, JSON.stringify(hostnames), config, "2026-01-01T00:00:00Z")
    .run();
}

const alpha = makeBrand("alpha", "Alpha Shop", ["alpha.test"], "playful");
const beta = makeBrand("beta", "Beta Shop", ["beta.test", "www.beta.test"]);

const SHELL = `<!doctype html><html lang="en"><head><title>Storefront</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"></head><body><div id="root"></div></body></html>`;

function fakeAssets(): Fetcher {
  return {
    fetch: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (path.endsWith(".js")) return new Response("console.log(1)", { headers: { "content-type": "text/javascript" } });
      return new Response(SHELL, { headers: { "content-type": "text/html; charset=utf-8" } });
    },
  } as unknown as Fetcher;
}

function page(url: string, overrides: Partial<Env> = {}) {
  return app.fetch(new Request(url), { ...env, ASSETS: fakeAssets(), ...overrides });
}

beforeAll(async () => {
  for (const statement of brandsMigration.split("--> statement-breakpoint")) {
    await env.DB.prepare(statement.trim()).run();
  }
});

beforeEach(async () => {
  clearBrandCache();
  await env.DB.prepare("DELETE FROM brands").run();
  await insert("alpha", alpha.hostnames, JSON.stringify(alpha));
  await insert("beta", beta.hostnames, JSON.stringify(beta));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("brand resolution by hostname (BT-02)", () => {
  it("finds the brand whose hostnames include the request host, ignoring port and case", async () => {
    expect((await resolveBrand(env.DB, new Request("http://alpha.test/"), { allowOverride: false })).slug).toBe("alpha");
    expect((await resolveBrand(env.DB, new Request("http://WWW.Beta.test:8787/x"), { allowOverride: false })).slug).toBe("beta");
  });

  it("uses the neutral brand for an unknown host", async () => {
    const brand = await resolveBrand(env.DB, new Request("http://nobody.test/"), { allowOverride: false });
    expect(brand.slug).toBe("neutral");
  });

  it("honors ?brand= only when the override is allowed", async () => {
    const request = new Request("http://alpha.test/?brand=beta");
    expect((await resolveBrand(env.DB, request, { allowOverride: true })).slug).toBe("beta");
    clearBrandCache();
    expect((await resolveBrand(env.DB, request, { allowOverride: false })).slug).toBe("alpha");
  });

  it("treats anything but development or test as production", () => {
    expect(overrideAllowed("development")).toBe(true);
    expect(overrideAllowed("test")).toBe(true);
    expect(overrideAllowed("production")).toBe(false);
    expect(overrideAllowed(undefined)).toBe(false);
    expect(overrideAllowed("")).toBe(false);
  });

  it("caches a lookup for a minute", async () => {
    const request = new Request("http://alpha.test/");
    await resolveBrand(env.DB, request, { allowOverride: false, now: 1_000 });
    await env.DB.prepare("DELETE FROM brands").run();
    expect((await resolveBrand(env.DB, request, { allowOverride: false, now: 30_000 })).slug).toBe("alpha");
    expect((await resolveBrand(env.DB, request, { allowOverride: false, now: 62_000 })).slug).toBe("neutral");
  });
});

describe("invalid brand data (BT-05)", () => {
  it("falls back to the neutral brand and logs an error for a config that fails validation", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await insert("broken", ["broken.test"], JSON.stringify({ ...alpha, slug: "broken", theme: { ...alpha.theme, palette: { ...alpha.theme.palette, primary: "nope" } } }));
    const brand = await resolveBrand(env.DB, new Request("http://broken.test/"), { allowOverride: false });
    expect(brand.slug).toBe("neutral");
    expect(error).toHaveBeenCalled();
  });

  it("falls back for config that is not JSON", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await insert("garbled", ["garbled.test"], "{not json");
    expect((await resolveBrand(env.DB, new Request("http://garbled.test/"), { allowOverride: false })).slug).toBe("neutral");
    expect(error).toHaveBeenCalled();
  });

  it("falls back when the database fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { prepare: () => { throw new Error("db down"); } } as unknown as D1Database;
    expect((await resolveBrand(broken, new Request("http://alpha.test/"), { allowOverride: false })).slug).toBe("neutral");
    expect(error).toHaveBeenCalled();
  });

  it("still serves a page (200) with the neutral brand inlined", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await insert("garbled", ["garbled.test"], "{not json");
    const response = await page("http://garbled.test/policies/terms");
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('data-brand="neutral"');
    expect(html).toContain("<title>Store</title>");
  });
});

describe("brand inlined into the HTML (BT-02, BT-04)", () => {
  it("adds title, description, share tags, favicon, first-paint CSS and the brand data", async () => {
    const response = await page("http://alpha.test/");
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('data-brand="alpha"');
    expect(html).toContain("<title>Alpha Shop title</title>");
    expect(html).toContain('<meta name="description" content="About Alpha Shop">');
    expect(html).toContain('<meta property="og:site_name" content="Alpha Shop">');
    expect(html).toContain('<meta property="og:title" content="Alpha Shop title">');
    expect(html).toContain('<meta name="twitter:card" content="summary">');
    expect(html).toContain('href="/api/media/brands/alpha/favicon.svg"');
    expect(html).not.toContain('href="/favicon.svg"');
    expect(html).toMatch(/<style id="brand-critical">[^<]*background:#fff8e7/);
    const data = /<script type="application\/json" id="brand-data">([^<]*)<\/script>/.exec(html);
    expect((JSON.parse(data?.[1] ?? "null") as BrandConfig).name).toBe("Alpha Shop");
  });

  it("serves different brands on different hosts for the same path", async () => {
    const a = await (await page("http://alpha.test/policies/returns")).text();
    const b = await (await page("http://beta.test/policies/returns")).text();
    expect(a).toContain("Alpha Shop title");
    expect(b).toContain("Beta Shop title");
    expect(b).not.toContain("Alpha Shop");
  });

  it("applies ?brand= in development and ignores it in production", async () => {
    expect(await (await page("http://alpha.test/?brand=beta")).text()).toContain("Beta Shop title");
    const production = await (await page("http://alpha.test/?brand=beta", { APP_ENV: "production" as never })).text();
    expect(production).toContain("Alpha Shop title");
    expect(production).not.toContain("Beta Shop");
  });

  it("leaves static files alone", async () => {
    const response = await page("http://alpha.test/assets/app.js");
    expect(await response.text()).toBe("console.log(1)");
  });

  it("escapes markup in brand data so a name cannot break out of the script or attributes", async () => {
    const hostile = { ...alpha, slug: "hostile", name: `Evil </script><b>"x"`, hostnames: ["hostile.test"] };
    await insert("hostile", hostile.hostnames, JSON.stringify(hostile));
    const html = await (await page("http://hostile.test/")).text();
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("</script><b>");
    expect(html).toContain("<title>Alpha Shop title</title>");
    expect(html).toContain("\\u003c/script\\u003e");
  });

  it("escapes JSON for script elements", () => {
    const out = escapeJsonForScript({ a: "</script><!--&\u2028" });
    expect(out).not.toMatch(/[<>&\u2028]/);
    expect(JSON.parse(out)).toEqual({ a: "</script><!--&\u2028" });
  });
});

describe("brand media route", () => {
  it("serves a brand asset from R2 with cache headers and a locked-down CSP", async () => {
    await env.MEDIA.put("brands/alpha/logo.svg", "<svg xmlns='http://www.w3.org/2000/svg'/>");
    const response = await exports.default.fetch("http://alpha.test/api/media/brands/alpha/logo.svg");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(response.headers.get("etag")).toBeTruthy();
    expect(await response.text()).toContain("<svg");
  });

  it("returns 404 for a missing object, a bad slug, or a bad file name", async () => {
    for (const path of ["brands/alpha/missing.svg", "brands/Alpha/logo.svg", "brands/alpha/logo.exe", "brands/alpha/.hidden.svg"]) {
      const response = await exports.default.fetch(`http://alpha.test/api/media/${path}`);
      expect(response.status).toBe(404);
    }
  });
});
