import { and, asc, eq, inArray } from "drizzle-orm";
import { createDb } from "../../db/client";
import { brandProducts, productImages, products, shippingProfiles, variants } from "../../db/schema";
import { productImageUrl } from "../../shared/catalog/types.ts";
import { MAX_LINE_QUANTITY, type CartLine, type CartQuote, type PricedLine } from "../../shared/checkout/types.ts";
import { shippingOptionFor } from "../../shared/checkout/shipping.ts";
import { publishable } from "../catalog/repository";

// CT-02: only the server computes prices. The client sends variant ids and quantities; every
// price, title and total below comes from the database. A variant is sold only while its product
// is live, visible to the brand and still passes the publish gate (CT-03).

export class MixedCurrencyError extends Error {
  constructor() {
    super("cart mixes currencies");
  }
}

function mergeLines(lines: CartLine[]): CartLine[] {
  const merged = new Map<string, number>();
  for (const line of lines) merged.set(line.variantId, Math.min(MAX_LINE_QUANTITY, (merged.get(line.variantId) ?? 0) + line.quantity));
  return [...merged].map(([variantId, quantity]) => ({ variantId, quantity }));
}

export interface PricedItem extends PricedLine {
  sku: string;
}

export async function quoteCart(database: D1Database, brandSlug: string, requested: CartLine[]): Promise<CartQuote & { items: PricedItem[] }> {
  const wanted = mergeLines(requested);
  const db = createDb(database);
  const ids = wanted.map((l) => l.variantId);
  const rows = ids.length
    ? await db
        .select({ variant: variants, product: products })
        .from(variants)
        .innerJoin(products, eq(products.id, variants.productId))
        .innerJoin(brandProducts, eq(brandProducts.productId, products.id))
        .where(and(inArray(variants.id, ids), eq(brandProducts.brandSlug, brandSlug), eq(products.status, "live")))
    : [];

  const okProducts = new Set(publishable(rows.map((r) => r.product)).map((p) => p.id));
  const sellable = rows.filter((r) => okProducts.has(r.product.id));
  const productIds = [...new Set(sellable.map((r) => r.product.id))];
  const profileIds = [...new Set(sellable.map((r) => r.product.shippingProfileId))];
  const [imageRows, profileRows] = await Promise.all([
    productIds.length ? db.select().from(productImages).where(inArray(productImages.productId, productIds)).orderBy(asc(productImages.position)) : [],
    profileIds.length ? db.select().from(shippingProfiles).where(inArray(shippingProfiles.id, profileIds)) : [],
  ]);

  const items: PricedItem[] = [];
  const unavailable: string[] = [];
  const delivery = { min: 0, max: 0 };
  for (const line of wanted) {
    const row = sellable.find((r) => r.variant.id === line.variantId);
    if (!row) {
      unavailable.push(line.variantId);
      continue;
    }
    const image = imageRows.find((i) => i.productId === row.product.id);
    const profile = profileRows.find((p) => p.id === row.product.shippingProfileId);
    if (profile) {
      delivery.min = Math.max(delivery.min, profile.handlingDaysMin + profile.transitDaysMin);
      delivery.max = Math.max(delivery.max, profile.handlingDaysMax + profile.transitDaysMax);
    }
    items.push({
      variantId: row.variant.id,
      sku: row.variant.sku,
      productSlug: row.product.slug,
      title: row.product.title,
      variantTitle: row.variant.title,
      quantity: line.quantity,
      unitPriceCents: row.variant.priceCents,
      lineTotalCents: row.variant.priceCents * line.quantity,
      image: image ? { url: productImageUrl(row.product.slug, image.file), alt: image.alt } : null,
    });
  }

  const currencies = new Set(sellable.filter((r) => items.some((i) => i.variantId === r.variant.id)).map((r) => r.variant.currency.toLowerCase()));
  if (currencies.size > 1) throw new MixedCurrencyError();
  const currency = (sellable.find((r) => items.some((i) => i.variantId === r.variant.id))?.variant.currency ?? "USD").toUpperCase();

  const subtotalCents = items.reduce((sum, i) => sum + i.lineTotalCents, 0);
  const option = items.length > 0 ? shippingOptionFor(subtotalCents) : { label: "Shipping", amountCents: 0 };
  return {
    currency,
    items,
    lines: items.map(({ sku: _sku, ...line }) => line),
    unavailable,
    subtotalCents,
    shipping: { label: option.label, amountCents: option.amountCents },
    totalCents: subtotalCents + option.amountCents,
    deliveryDays: delivery,
  };
}
