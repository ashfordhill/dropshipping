import type { CollectionView, ProductDetail, ProductSummary } from "../../shared/catalog/types.ts";

// Typed fetchers for the catalog API. The server decides what a brand may see; `brand`
// is sent so a `?brand=` preview page asks for the same brand it was rendered with, and
// production ignores it (BT-02).

export class NotFoundError extends Error {
  constructor() {
    super("not found");
  }
}

async function getJson<T>(path: string, brand: string, params: Record<string, string> = {}, signal?: AbortSignal): Promise<T> {
  const query = new URLSearchParams({ ...params, brand });
  const response = await fetch(`/api/catalog/${path}?${query}`, { signal, headers: { accept: "application/json" } });
  if (response.status === 404) throw new NotFoundError();
  if (!response.ok) throw new Error(`catalog request failed (${response.status})`);
  return (await response.json()) as T;
}

export const catalogApi = {
  product: (brand: string, slug: string, signal?: AbortSignal) => getJson<ProductDetail>(`products/${slug}`, brand, {}, signal),
  collection: (brand: string, slug: string, signal?: AbortSignal) => getJson<CollectionView>(`collections/${slug}`, brand, {}, signal),
  productsBySlugs: async (brand: string, slugs: string[], signal?: AbortSignal) =>
    (await getJson<{ products: ProductSummary[] }>("products", brand, { slugs: slugs.join(",") }, signal)).products,
  search: async (brand: string, q: string, signal?: AbortSignal) =>
    (await getJson<{ products: ProductSummary[] }>("search", brand, { q }, signal)).products,
};
