import { brandAssetUrl, type BrandConfig } from "../../shared/brand/schema.ts";
import type { PageMeta } from "../seo/pages";

// BT-02 / BT-04: put the brand into the page at the edge so the first paint already
// has the right colors, title, favicon and share tags, and the client reads the same
// data from the page instead of fetching it.

export const BRAND_DATA_ID = "brand-data";

const ICON_TYPES: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  webp: "image/webp",
  jpg: "image/jpeg",
};

/** JSON safe to place inside a <script> element. */
export function escapeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

/** First-paint CSS. Every value comes from validated hex colors and font stacks. */
export function criticalCss(brand: BrandConfig): string {
  const { palette, fonts } = brand.theme;
  return (
    `:root{--brand-background:${palette.background};--brand-text:${palette.text};--brand-primary:${palette.primary}}` +
    `html,body{margin:0;background:${palette.background};color:${palette.text};font-family:${fonts.body}}`
  );
}

/** A page's own meta (CT-05) replaces the brand's generic title and description. */
export function injectBrand(response: Response, brand: BrandConfig, page?: PageMeta): Response {
  const title = page?.title ?? brand.seo.title;
  const description = page?.description ?? brand.seo.description;
  const favicon = brand.assets.favicon;
  const faviconHref = favicon ? brandAssetUrl(brand.slug, favicon) : null;
  const faviconType = favicon ? (ICON_TYPES[favicon.split(".").pop() ?? ""] ?? "image/svg+xml") : null;

  const rewriter = new HTMLRewriter()
    .on("html", {
      element(element) {
        element.setAttribute("data-brand", brand.slug);
      },
    })
    .on("title", {
      element(element) {
        element.setInnerContent(title);
      },
    })
    .on('link[rel="icon"]', {
      element(element) {
        if (faviconHref && faviconType) {
          element.setAttribute("href", faviconHref);
          element.setAttribute("type", faviconType);
        }
      },
    })
    .on("head", {
      element(element) {
        const meta = (attrs: Record<string, string>) => {
          const pairs = Object.entries(attrs)
            .map(([name, value]) => `${name}="${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`)
            .join(" ");
          return `<meta ${pairs}>`;
        };
        const tags = [
          meta({ name: "description", content: description }),
          meta({ name: "theme-color", content: brand.theme.palette.primary }),
          meta({ property: "og:type", content: page?.ogType ?? "website" }),
          meta({ property: "og:site_name", content: brand.name }),
          meta({ property: "og:title", content: title }),
          meta({ property: "og:description", content: description }),
          meta({ name: "twitter:card", content: page?.image ? "summary_large_image" : "summary" }),
          meta({ name: "twitter:title", content: title }),
          meta({ name: "twitter:description", content: description }),
        ];
        if (page) {
          tags.push(`<link rel="canonical" href="${page.canonicalUrl.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}">`);
          tags.push(meta({ property: "og:url", content: page.canonicalUrl }));
          if (page.image) {
            tags.push(meta({ property: "og:image", content: page.image }), meta({ name: "twitter:image", content: page.image }));
          }
        }
        element.append(tags.join(""), { html: true });
        element.append(`<style id="brand-critical">${criticalCss(brand)}</style>`, { html: true });
        if (page?.jsonLd) {
          element.append(`<script type="application/ld+json">${escapeJsonForScript(page.jsonLd)}</script>`, { html: true });
        }
        element.append(`<script type="application/json" id="${BRAND_DATA_ID}">${escapeJsonForScript(brand)}</script>`, {
          html: true,
        });
      },
    });
  return rewriter.transform(response);
}
