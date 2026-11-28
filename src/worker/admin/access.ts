import type { MiddlewareHandler } from "hono";

// AD-01: /admin and /api/admin sit behind Cloudflare Access when deployed, and the Worker also verifies the
// Access token (a JWT in the `Cf-Access-Jwt-Assertion` header), so a missing or misconfigured Access policy
// cannot expose the back office. The check fails closed: with no Access settings and no development
// bypass, every request is refused. The bypass works only when APP_ENV is exactly "development".

export interface AccessIdentity {
  email: string;
  via: "access" | "development";
}

export type AccessResult = { ok: true; identity: AccessIdentity } | { ok: false; status: 401 | 403 | 503; reason: string };

interface Jwk extends JsonWebKey {
  kid?: string;
}
interface CachedKeys {
  expires: number;
  keys: Jwk[];
}

const KEY_TTL_MS = 10 * 60_000;
const LEEWAY_SECONDS = 60;
const keyCache = new Map<string, CachedKeys>();

export function clearAccessKeyCache(): void {
  keyCache.clear();
}

/** The Access team's origin. The setting wins so a test can point it at a stand-in (AQ-03). */
export function accessBase(env: Pick<Env, "ACCESS_TEAM_DOMAIN" | "ACCESS_BASE_URL">): string | null {
  const override = env.ACCESS_BASE_URL?.trim();
  if (override) return override.replace(/\/+$/, "");
  const team = env.ACCESS_TEAM_DOMAIN?.trim();
  if (!team) return null;
  return `https://${team.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(decodeBase64Url(part)));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function fetchKeys(base: string, force: boolean, now: number): Promise<Jwk[]> {
  const hit = keyCache.get(base);
  if (hit && hit.expires > now && !force) return hit.keys;
  const response = await fetch(`${base}/cdn-cgi/access/certs`);
  if (!response.ok) throw new Error(`Access certificates answered ${response.status}`);
  const body = (await response.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  keyCache.set(base, { expires: now + KEY_TTL_MS, keys });
  return keys;
}

export async function verifyAccessToken(env: Env, token: string, now: number = Date.now()): Promise<AccessResult> {
  const base = accessBase(env);
  const audience = env.ACCESS_AUD?.trim();
  if (!base || !audience) return { ok: false, status: 503, reason: "Cloudflare Access is not configured for this Worker" };

  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, status: 401, reason: "Malformed Access token" };
  const header = decodeJson(parts[0]!);
  const claims = decodeJson(parts[1]!);
  if (!header || !claims) return { ok: false, status: 401, reason: "Malformed Access token" };
  // Only RS256 is accepted: never "none", never a symmetric algorithm.
  if (header.alg !== "RS256" || typeof header.kid !== "string") return { ok: false, status: 401, reason: "Unsupported Access token" };

  let keys: Jwk[];
  try {
    keys = await fetchKeys(base, false, now);
    if (!keys.some((k) => k.kid === header.kid)) keys = await fetchKeys(base, true, now);
  } catch (error) {
    console.error("could not load Access certificates", { error: String(error) });
    return { ok: false, status: 503, reason: "Access certificates are unavailable" };
  }
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return { ok: false, status: 401, reason: "Unknown Access signing key" };

  let valid = false;
  try {
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decodeBase64Url(parts[2]!), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, status: 401, reason: "Access token signature is not valid" };

  const seconds = Math.floor(now / 1000);
  if (typeof claims.exp !== "number" || claims.exp + LEEWAY_SECONDS < seconds) return { ok: false, status: 401, reason: "Access token has expired" };
  if (typeof claims.nbf === "number" && claims.nbf - LEEWAY_SECONDS > seconds) return { ok: false, status: 401, reason: "Access token is not valid yet" };
  if (claims.iss !== base) return { ok: false, status: 403, reason: "Access token is from another team" };
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(audience)) return { ok: false, status: 403, reason: "Access token is for another application" };
  const email = typeof claims.email === "string" && claims.email ? claims.email : typeof claims.sub === "string" ? claims.sub : "";
  if (!email) return { ok: false, status: 403, reason: "Access token names no one" };
  return { ok: true, identity: { email, via: "access" } };
}

export async function checkAccess(env: Env, request: Request): Promise<AccessResult> {
  // wrangler.jsonc types APP_ENV as "production"; local runs set it to "development".
  if ((env.APP_ENV as string | undefined) === "development") return { ok: true, identity: { email: "dev@localhost", via: "development" } };
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) {
    // With nothing configured, say so; otherwise this is just an unauthenticated request.
    if (!accessBase(env) || !env.ACCESS_AUD?.trim()) return { ok: false, status: 503, reason: "Cloudflare Access is not configured for this Worker" };
    return { ok: false, status: 401, reason: "Sign in through Cloudflare Access" };
  }
  return verifyAccessToken(env, token);
}

type Variables = { admin: AccessIdentity };

/** Guards `/api/admin/*` and `/admin*`. Sets the caller's identity for the handlers behind it. */
export const requireAccess: MiddlewareHandler<{ Bindings: Env; Variables: Variables }> = async (c, next) => {
  const result = await checkAccess(c.env, c.req.raw);
  if (!result.ok) {
    console.error("admin request refused", { path: new URL(c.req.url).pathname, status: result.status, reason: result.reason });
    return c.json({ error: result.status === 401 ? "unauthorized" : result.status === 403 ? "forbidden" : "unavailable", message: result.reason }, result.status, { "cache-control": "no-store" });
  }
  c.set("admin", result.identity);
  c.header("cache-control", "no-store");
  c.header("x-robots-tag", "noindex");
  await next();
};
