import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { createDb } from "../../db/client";
import { brandProducts, collections, productCollections, productImages, products, shippingProfiles, variants } from "../../db/schema";
import { deliveryWindow } from "../../shared/catalog/delivery.ts";
import { productImageUrl, type CollectionView, type ProductDetail, type ProductSummary } from "../../shared/catalog/types.ts";
import { canPublish, complianceBadges, type ComplianceInput } from "../../shared/compliance/index.ts";

type Db = ReturnType<typeof createDb>;
type ProductRow = typeof products.$inferSelect;

export const SEARCH_LIMIT = 48;
export const SLUG_LIST_LIMIT = 12;

export function rowCompliance(row: ProductRow): ComplianceInput {
  return {
    ageGradeMin: row.ageGradeMin,
    batteries: row.batteries,
    magnets: row.magnets,
    smallParts: row.smallParts,
    containsPlantMaterial: row.containsPlantMaterial,
    cpscRegulated: row.cpscRegulated,
    cpcFile: row.cpcFile,
    hsCode: row.hsCode,
    countryOfOrigin: row.countryOfOrigin,
  };
}

/**
 * CT-03: the storefront only ever shows products that are live, visible to the brand
 * and still pass the publish gate. A live row that fails the gate (edited by hand in
 * the database, say) is hidden and logged rather than sold.
 */
export function publishable(rows: ProductRow[]): ProductRow[] {
  return rows.filter((row) => {
    const decision = canPublish(rowCompliance(row));
    if (!decision.ok) {
      console.error("live product fails the publish gate and is hidden", { slug: row.slug, blockers: decision.blockers.map((b) => b.code) });
    }
    return decision.ok;
  });
}

/** Products joined to the brand's visibility rows; callers add the where clause. */
function visibleProducts(db: Db) {
  return db.select({ product: products }).from(products).innerJoin(brandProducts, eq(brandProducts.productId, products.id));
}

async function summaries(db: Db, rows: ProductRow[]): Promise<ProductSummary[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [variantRows, imageRows] = await Promise.all([
    db.select().from(variants).where(inArray(variants.productId, ids)).orderBy(asc(variants.position)),
    db.select().from(productImages).where(inArray(productImages.productId, ids)).orderBy(asc(productImages.position)),
  ]);
  const out: ProductSummary[] = [];
  for (const row of rows) {
    const own = variantRows.filter((v) => v.productId === row.id);
    if (own.length === 0) continue; // nothing to buy
    const cheapest = own.reduce((a, b) => (b.priceCents < a.priceCents ? b : a));
    const first = imageRows.find((i) => i.productId === row.id);
    out.push({
      slug: row.slug,
      title: row.title,
      priceCents: cheapest.priceCents,
      currency: cheapest.currency,
      priceVaries: own.some((v) => v.priceCents !== cheapest.priceCents),
      image: first ? { url: productImageUrl(row.slug, first.file), alt: first.alt } : null,
    });
  }
  return out;
}

/** Products by slug, in the order asked for. Unknown, hidden or non-live slugs are skipped. */
export async function productsBySlugs(database: D1Database, brandSlug: string, slugs: string[]): Promise<ProductSummary[]> {
  const wanted = [...new Set(slugs)].slice(0, SLUG_LIST_LIMIT);
  if (wanted.length === 0) return [];
  const db = createDb(database);
  const found = await visibleProducts(db).where(
    and(eq(brandProducts.brandSlug, brandSlug), eq(products.status, "live"), inArray(products.slug, wanted)),
  );
  const rows = publishable(found.map((r) => r.product));
  const list = await summaries(db, rows);
  return wanted.flatMap((slug) => list.filter((p) => p.slug === slug));
}

export async function getCollection(database: D1Database, brandSlug: string, slug: string): Promise<CollectionView | null> {
  const db = createDb(database);
  const collection = (await db.select().from(collections).where(eq(collections.slug, slug)).limit(1))[0];
  if (!collection) return null;
  const found = await db
    .select({ product: products })
    .from(productCollections)
    .innerJoin(products, eq(products.id, productCollections.productId))
    .innerJoin(brandProducts, eq(brandProducts.productId, products.id))
    .where(and(eq(productCollections.collectionId, collection.id), eq(brandProducts.brandSlug, brandSlug), eq(products.status, "live")))
    .orderBy(asc(productCollections.position), asc(products.title));
  const list = await summaries(db, publishable(found.map((r) => r.product)));
  // A collection with nothing for this brand does not exist on its storefront.
  if (list.length === 0) return null;
  return { slug: collection.slug, title: collection.title, description: collection.description, products: list };
}

export async function getProduct(database: D1Database, brandSlug: string, slug: string, now: Date = new Date()): Promise<ProductDetail | null> {
  const db = createDb(database);
  const found = await visibleProducts(db).where(
    and(eq(brandProducts.brandSlug, brandSlug), eq(products.status, "live"), eq(products.slug, slug)),
  );
  const row = publishable(found.map((r) => r.product))[0];
  if (!row) return null;

  const [variantRows, imageRows, profile, collectionRows] = await Promise.all([
    db.select().from(variants).where(eq(variants.productId, row.id)).orderBy(asc(variants.position)),
    db.select().from(productImages).where(eq(productImages.productId, row.id)).orderBy(asc(productImages.position)),
    db.select().from(shippingProfiles).where(eq(shippingProfiles.id, row.shippingProfileId)).limit(1),
    db
      .select({ slug: collections.slug, title: collections.title })
      .from(productCollections)
      .innerJoin(collections, eq(collections.id, productCollections.collectionId))
      .where(eq(productCollections.productId, row.id))
      .orderBy(asc(collections.position)),
  ]);
  const shipping = profile[0];
  if (variantRows.length === 0 || !shipping) return null;

  const cheapest = variantRows.reduce((a, b) => (b.priceCents < a.priceCents ? b : a));
  const images = imageRows.map((i) => ({ url: productImageUrl(row.slug, i.file), alt: i.alt }));
  return {
    slug: row.slug,
    title: row.title,
    description: row.description,
    variantLabel: row.variantLabel,
    priceCents: cheapest.priceCents,
    currency: cheapest.currency,
    priceVaries: variantRows.some((v) => v.priceCents !== cheapest.priceCents),
    image: images[0] ?? null,
    images,
    variants: variantRows.map((v) => ({ id: v.id, title: v.title, priceCents: v.priceCents, currency: v.currency })),
    badges: complianceBadges(rowCompliance(row)),
    delivery: deliveryWindow(shipping, now),
    collections: collectionRows,
  };
}

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Splits a query into at most five lowercase terms; every term must match the title or description. */
export function searchTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 5);
}

export async function searchProducts(database: D1Database, brandSlug: string, query: string): Promise<ProductSummary[]> {
  const terms = searchTerms(query.slice(0, 80));
  if (terms.length === 0) return [];
  const db = createDb(database);
  const clauses = terms.map((term) => {
    const pattern = `%${escapeLike(term)}%`;
    return or(sql`${products.title} like ${pattern} escape '\\'`, sql`${products.description} like ${pattern} escape '\\'`);
  });
  const found = await visibleProducts(db)
    .where(and(eq(brandProducts.brandSlug, brandSlug), eq(products.status, "live"), ...clauses))
    .orderBy(asc(products.title))
    .limit(SEARCH_LIMIT);
  return summaries(db, publishable(found.map((r) => r.product)));
}

export interface SitemapEntries {
  products: { slug: string; updatedAt: string }[];
  collections: { slug: string }[];
}

export async function sitemapEntries(database: D1Database, brandSlug: string): Promise<SitemapEntries> {
  const db = createDb(database);
  const found = await visibleProducts(db)
    .where(and(eq(brandProducts.brandSlug, brandSlug), eq(products.status, "live")))
    .orderBy(asc(products.slug));
  const rows = publishable(found.map((r) => r.product));
  const ids = rows.map((r) => r.id);
  let collectionSlugs: { slug: string }[] = [];
  if (ids.length > 0) {
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
    const seen = new Set<string>();
    for (const chunk of chunks) {
      const rowsForChunk = await db
        .select({ slug: collections.slug, position: collections.position })
        .from(productCollections)
        .innerJoin(collections, eq(collections.id, productCollections.collectionId))
        .where(inArray(productCollections.productId, chunk));
      for (const r of rowsForChunk) seen.add(`${String(r.position).padStart(4, "0")}:${r.slug}`);
    }
    collectionSlugs = [...seen].sort().map((key) => ({ slug: key.slice(5) }));
  }
  return { products: rows.map((r) => ({ slug: r.slug, updatedAt: r.updatedAt })), collections: collectionSlugs };
}

