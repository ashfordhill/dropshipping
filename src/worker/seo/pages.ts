import type { BrandConfig } from "../../shared/brand/schema.ts";
import { getCollection, getProduct } from "../catalog/repository";
import { collectionJsonLd, productJsonLd } from "./jsonld";

// CT-05: product and collection pages carry their own title, description, Open Graph
// and Twitter tags and structured data in the raw HTML, put there at the edge.

export interface PageMeta {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType: "website" | "product";
  image?: string;
  jsonLd?: Record<string, unknown>;
}

export type PageLookup = { kind: "none" } | { kind: "missing" } | { kind: "found"; meta: PageMeta };

const ROUTE = /^\/(products|collections)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/;

/** One-line summary for meta descriptions. */
export function summarize(text: string, max = 200): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).trimEnd()}…`;
}

export async function lookupPage(database: D1Database, brand: BrandConfig, url: URL): Promise<PageLookup> {
  const match = ROUTE.exec(url.pathname);
  if (!match) return { kind: "none" };
  const [, kind, slug] = match as unknown as [string, string, string];
  const origin = url.origin;

  try {
    if (kind === "products") {
      const product = await getProduct(database, brand.slug, slug);
      if (!product) return { kind: "missing" };
      return {
        kind: "found",
        meta: {
          title: `${product.title} | ${brand.name}`,
          description: summarize(product.description),
          canonicalUrl: `${origin}/products/${product.slug}`,
          ogType: "product",
          image: product.image ? `${origin}${product.image.url}` : undefined,
          jsonLd: productJsonLd(brand, product, origin),
        },
      };
    }
    const collection = await getCollection(database, brand.slug, slug);
    if (!collection) return { kind: "missing" };
    const firstImage = collection.products.find((p) => p.image)?.image;
    return {
      kind: "found",
      meta: {
        title: `${collection.title} | ${brand.name}`,
        description: summarize(collection.description),
        canonicalUrl: `${origin}/collections/${collection.slug}`,
        ogType: "website",
        image: firstImage ? `${origin}${firstImage.url}` : undefined,
        jsonLd: collectionJsonLd(brand, collection, origin),
      },
    };
  } catch (error) {
    // A catalog problem must not break the page; the client shows its own error state.
    console.error("page metadata lookup failed", { error: String(error) });
    return { kind: "none" };
  }
}
