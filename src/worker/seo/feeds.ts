import type { BrandConfig } from "../../shared/brand/schema.ts";
import { POLICY_SLUGS } from "../../shared/brand/schema.ts";
import type { SitemapEntries } from "../catalog/repository";

export function robotsTxt(origin: string): string {
  return ["User-agent: *", "Allow: /", "Disallow: /api/", "Disallow: /admin", "Disallow: /cart", "Disallow: /checkout/", "Disallow: /orders/", "Disallow: /dev/", "", `Sitemap: ${origin}/sitemap.xml`, ""].join("\n");
}

function xmlEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export function sitemapXml(origin: string, _brand: BrandConfig, entries: SitemapEntries): string {
  const urls: { loc: string; lastmod?: string }[] = [
    { loc: `${origin}/` },
    ...entries.collections.map((c) => ({ loc: `${origin}/collections/${c.slug}` })),
    ...entries.products.map((p) => ({ loc: `${origin}/products/${p.slug}`, lastmod: p.updatedAt.slice(0, 10) })),
    ...POLICY_SLUGS.map((slug) => ({ loc: `${origin}/policies/${slug}` })),
  ];
  const body = urls
    .map((u) => `  <url><loc>${xmlEscape(u.loc)}</loc>${u.lastmod ? `<lastmod>${xmlEscape(u.lastmod)}</lastmod>` : ""}</url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}
