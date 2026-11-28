import type { ComplianceBadge } from "../compliance/index.ts";
import type { DeliveryWindow } from "./delivery.ts";

// Shapes the catalog API returns to the storefront. Prices are integer cents plus a
// currency code (CT-02); the server computes them and the client only formats.

export interface CatalogImage {
  url: string;
  alt: string;
}

export interface ProductSummary {
  slug: string;
  title: string;
  /** Lowest variant price. */
  priceCents: number;
  currency: string;
  /** True when variants have different prices, so the tile says "From". */
  priceVaries: boolean;
  image: CatalogImage | null;
}

export interface VariantView {
  id: string;
  title: string;
  priceCents: number;
  currency: string;
}

export interface ProductDetail extends ProductSummary {
  description: string;
  variantLabel: string;
  variants: VariantView[];
  images: CatalogImage[];
  badges: ComplianceBadge[];
  delivery: DeliveryWindow;
  collections: { slug: string; title: string }[];
}

export interface CollectionView {
  slug: string;
  title: string;
  description: string;
  products: ProductSummary[];
}

export const PRODUCT_STATUSES = ["draft", "live", "retired"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export function productImageUrl(productSlug: string, file: string): string {
  return `/api/media/products/${productSlug}/${file}`;
}

export function productImageKey(productSlug: string, file: string): string {
  return `products/${productSlug}/${file}`;
}
