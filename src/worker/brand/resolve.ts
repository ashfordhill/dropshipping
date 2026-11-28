import { eq, sql } from "drizzle-orm";
import { createDb } from "../../db/client";
import { brands } from "../../db/schema";
import { NEUTRAL_BRAND } from "../../shared/brand/neutral.ts";
import { parseBrandConfig, type BrandConfig } from "../../shared/brand/schema.ts";

// BT-02: the brand comes from the hostname. `?brand=<slug>` works only outside production.

const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 200;
const cache = new Map<string, { expires: number; brand: BrandConfig }>();

export function clearBrandCache(): void {
  cache.clear();
}

/** The override is allowed only when APP_ENV says so; anything else counts as production. */
export function overrideAllowed(appEnv: string | undefined): boolean {
  return appEnv === "development" || appEnv === "test";
}

export function hostnameOf(request: Request): string {
  const url = new URL(request.url);
  return url.hostname.toLowerCase();
}

function remember(key: string, brand: BrandConfig, now: number): void {
  if (cache.size >= CACHE_MAX_ENTRIES) cache.clear();
  cache.set(key, { expires: now + CACHE_TTL_MS, brand });
}

function parseStored(slug: string, raw: string): BrandConfig {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    console.error("brand config is not valid JSON; using the neutral theme", { slug });
    return NEUTRAL_BRAND;
  }
  const parsed = parseBrandConfig(data);
  if (!parsed.ok) {
    // BT-05: log and fall back; never break the site.
    console.error("brand config failed validation; using the neutral theme", { slug, issues: parsed.issues });
    return NEUTRAL_BRAND;
  }
  return parsed.brand;
}

export async function resolveBrand(
  database: D1Database,
  request: Request,
  options: { allowOverride: boolean; now?: number },
): Promise<BrandConfig> {
  const now = options.now ?? Date.now();
  const url = new URL(request.url);
  const override = options.allowOverride ? url.searchParams.get("brand") : null;
  const key = override ? `slug:${override}` : `host:${hostnameOf(request)}`;

  const hit = cache.get(key);
  if (hit && hit.expires > now) return hit.brand;

  let brand: BrandConfig = NEUTRAL_BRAND;
  try {
    const db = createDb(database);
    const rows = override
      ? await db.select({ slug: brands.slug, config: brands.config }).from(brands).where(eq(brands.slug, override)).limit(1)
      : await db
          .select({ slug: brands.slug, config: brands.config })
          .from(brands)
          .where(sql`exists (select 1 from json_each(${brands.hostnames}) where value = ${hostnameOf(request)})`)
          .limit(1);
    const row = rows[0];
    if (row) brand = parseStored(row.slug, row.config);
  } catch (error) {
    console.error("brand lookup failed; using the neutral theme", { error: String(error) });
  }
  remember(key, brand, now);
  return brand;
}
