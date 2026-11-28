import type { BrandConfig } from "../../shared/brand/schema.ts";
import type { CollectionView, ProductDetail, ProductSummary } from "../../shared/catalog/types.ts";
import { centsToDecimal } from "../../shared/money.ts";

// CT-05: schema.org structured data placed in the raw HTML. Prices come straight from
// the integer cents the server stores (CT-02).

const abs = (origin: string, path: string) => (/^https?:\/\//.test(path) ? path : `${origin}${path}`);

export function productJsonLd(brand: BrandConfig, product: ProductDetail, origin: string): Record<string, unknown> {
  const url = `${origin}/products/${product.slug}`;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.title,
    description: product.description,
    image: product.images.map((image) => abs(origin, image.url)),
    url,
    brand: { "@type": "Brand", name: brand.name },
    offers: product.variants.map((variant) => ({
      "@type": "Offer",
      name: variant.title,
      price: centsToDecimal(variant.priceCents),
      priceCurrency: variant.currency,
      availability: "https://schema.org/InStock",
      url,
    })),
  };
}

function summaryJsonLd(brand: BrandConfig, product: ProductSummary, origin: string): Record<string, unknown> {
  return {
    "@type": "Product",
    name: product.title,
    url: `${origin}/products/${product.slug}`,
    ...(product.image ? { image: abs(origin, product.image.url) } : {}),
    brand: { "@type": "Brand", name: brand.name },
    offers: { "@type": "Offer", price: centsToDecimal(product.priceCents), priceCurrency: product.currency, availability: "https://schema.org/InStock" },
  };
}

/** A collection page lists its products as Product entries inside an ItemList. */
export function collectionJsonLd(brand: BrandConfig, collection: CollectionView, origin: string): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: collection.title,
    description: collection.description,
    url: `${origin}/collections/${collection.slug}`,
    mainEntity: {
      "@type": "ItemList",
      itemListElement: collection.products.map((product, index) => ({
        "@type": "ListItem",
        position: index + 1,
        item: summaryJsonLd(brand, product, origin),
      })),
    },
  };
}
