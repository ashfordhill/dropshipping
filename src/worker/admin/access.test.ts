import { env } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../index";
import { applyMigrations } from "../test/migrate";
import { clearAccessKeyCache } from "./access";

// AD-01: the Worker verifies the Cloudflare Access token itself, and fails closed. AQ-03: the Access
// certificate service is reached through ACCESS_BASE_URL, which these tests point at a stand-in.

const SHELL = `<!doctype html><html lang="en"><head><title>Admin</title></head><body></body></html>`;
const assets = { fetch: async () => new Response(SHELL, { headers: { "content-type": "text/html" } }) } as unknown as Fetcher;
const call = (path: string, init: RequestInit = {}, over: Record<string, unknown> = {}) => app.fetch(new Request(`http://admin.test${path}`, init), { ...env, ASSETS: assets, ...over } as unknown as Env);

const BASE = "http://access.stand-in.test:12113";
const AUD = "aud-tag-0123456789";
const configured = { ACCESS_BASE_URL: BASE, ACCESS_AUD: AUD, APP_ENV: "production" };

const b64 = (data: ArrayBuffer | string) => {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

interface Pair {
  privateKey: CryptoKey;
  jwk: JsonWebKey & { kid: string };
}
async function makePair(kid: string): Promise<Pair> {
  const pair = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  return { privateKey: pair.privateKey, jwk: { ...jwk, kid, alg: "RS256", use: "sig" } };
}

async function sign(pair: Pair, claims: Record<string, unknown>, header: Record<string, unknown> = {}): Promise<string> {
  const head = b64(JSON.stringify({ alg: "RS256", kid: pair.jwk.kid, typ: "JWT", ...header }));
  const body = b64(JSON.stringify(claims));
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64(signature)}`;
}

let main: Pair;
let other: Pair;
let certCalls: number;
const now = () => Math.floor(Date.now() / 1000);
const claims = (extra: Record<string, unknown> = {}) => ({ iss: BASE, aud: [AUD], email: "owner@example.test", exp: now() + 600, iat: now(), ...extra });
const withToken = (token: string) => ({ headers: { "cf-access-jwt-assertion": token } });

beforeAll(async () => {
  await applyMigrations();
  main = await makePair("key-main");
  other = await makePair("key-other");
});

beforeEach(() => {
  clearAccessKeyCache();
  certCalls = 0;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url !== `${BASE}/cdn-cgi/access/certs`) throw new Error(`unexpected outside request: ${url}`);
    certCalls++;
    return new Response(JSON.stringify({ keys: [main.jwk] }), { headers: { "content-type": "application/json" } });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("the development bypass (AD-01)", () => {
  it("works only when APP_ENV is development", async () => {
    expect((await call("/api/admin/me", {}, { APP_ENV: "development" })).status).toBe(200);
    for (const appEnv of ["production", "test", "staging", undefined]) {
      const response = await call("/api/admin/me", {}, { APP_ENV: appEnv });
      expect([401, 503], `APP_ENV ${String(appEnv)}`).toContain(response.status);
    }
  });

  it("guards the page as well as the API", async () => {
    expect((await call("/admin/", {}, { APP_ENV: "production" })).status).toBe(503);
    expect((await call("/admin", {}, { APP_ENV: "production" })).status).toBe(503);
    expect((await call("/admin/", {}, { APP_ENV: "development" })).status).toBe(200);
  });

  it("serves the admin page without a brand inlined", async () => {
    const response = await call("/admin/", {}, { APP_ENV: "development" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    expect(await response.text()).not.toContain("__BRAND__");
  });
});

describe("the Access token (AD-01)", () => {
  it("refuses everything when Access is not configured, even with a token", async () => {
    const token = await sign(main, claims());
    expect((await call("/api/admin/me", withToken(token), { APP_ENV: "production", ACCESS_AUD: undefined, ACCESS_BASE_URL: undefined, ACCESS_TEAM_DOMAIN: undefined })).status).toBe(503);
  });

  it("lets a valid token in and names the caller", async () => {
    const response = await call("/api/admin/me", withToken(await sign(main, claims())), configured);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ email: "owner@example.test", via: "access" });
  });

  it("derives the certificate address from the team domain by default", async () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      seen.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      return new Response(JSON.stringify({ keys: [main.jwk] }));
    });
    const team = "team-one.cloudflareaccess.com";
    const token = await sign(main, claims({ iss: `https://${team}` }));
    const response = await call("/api/admin/me", withToken(token), { APP_ENV: "production", ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: AUD, ACCESS_BASE_URL: undefined });
    expect(response.status).toBe(200);
    expect(seen).toEqual([`https://${team}/cdn-cgi/access/certs`]);
  });

  it("asks for no token on /api/webhooks, which Access bypasses and signatures protect", async () => {
    expect((await call("/api/webhooks/stripe", { method: "POST", body: "{}" }, configured)).status).not.toBe(401);
  });

  it("answers 401 with no token and caches the certificates between requests", async () => {
    expect((await call("/api/admin/me", {}, configured)).status).toBe(401);
    const token = await sign(main, claims());
    expect((await call("/api/admin/me", withToken(token), configured)).status).toBe(200);
    expect((await call("/api/admin/me", withToken(token), configured)).status).toBe(200);
    expect(certCalls).toBe(1);
  });

  const refusals: [string, () => Promise<string>, number][] = [
    ["an expired token", () => sign(main, claims({ exp: now() - 3600 })), 401],
    ["a token that is not valid yet", () => sign(main, claims({ nbf: now() + 3600 })), 401],
    ["a token for another application", () => sign(main, claims({ aud: ["someone-else"] })), 403],
    ["a token from another team", () => sign(main, claims({ iss: "https://another.cloudflareaccess.com" })), 403],
    ["a token that names no one", () => sign(main, claims({ email: undefined, sub: undefined })), 403],
    ["a token signed with another key", () => sign({ ...other, jwk: { ...other.jwk, kid: "key-main" } }, claims()), 401],
    ["a key id the team does not publish", () => sign(other, claims()), 401],
    ["an unsigned token", async () => `${b64(JSON.stringify({ alg: "none", kid: "key-main" }))}.${b64(JSON.stringify(claims()))}.`, 401],
    ["a symmetric algorithm", () => sign(main, claims(), { alg: "HS256" }), 401],
    ["garbage", async () => "not-a-token", 401],
  ];
  for (const [name, make, status] of refusals) {
    it(`refuses ${name}`, async () => {
      expect((await call("/api/admin/me", withToken(await make()), configured)).status).toBe(status);
    });
  }

  it("refuses a token whose payload was changed after signing", async () => {
    const token = await sign(main, claims({ email: "owner@example.test" }));
    const [head, , signature] = token.split(".");
    const forged = `${head}.${b64(JSON.stringify(claims({ email: "intruder@example.test" })))}.${signature}`;
    expect((await call("/api/admin/me", withToken(forged), configured)).status).toBe(401);
  });

  it("fails closed when the certificates cannot be loaded", async () => {
    vi.stubGlobal("fetch", async () => new Response("nope", { status: 500 }));
    expect((await call("/api/admin/me", withToken(await sign(main, claims())), configured)).status).toBe(503);
  });

  it("guards every admin route, not just /me", async () => {
    for (const path of ["/api/admin/orders", "/api/admin/tasks", "/api/admin/products", "/api/admin/vendors", "/api/admin/offers", "/api/admin/brands", "/api/admin/media/brands/demo/logo.svg", "/api/admin/nonsense"]) {
      expect((await call(path, {}, configured)).status, path).toBe(401);
    }
  });
});
