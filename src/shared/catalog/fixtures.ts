import { z } from "zod";
import { BATTERY_VALUES } from "../compliance/index.ts";
import { PRODUCT_STATUSES } from "./types.ts";

// Shape of the made-up demo catalog under fixtures/products. The seed script validates
// it with these schemas and runs the publish gate before anything goes live (CT-03).

const slug = z.string().min(1).max(60).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const text = (max: number) => z.string().trim().min(1).max(max);
const imageFile = z.string().regex(/^[a-z0-9][a-z0-9._-]*\.(png|webp|jpg)$/);
const days = z.number().int().min(0).max(120);

export const shippingProfileFixture = z
  .object({
    id: slug,
    name: text(60),
    handlingDaysMin: days,
    handlingDaysMax: days,
    transitDaysMin: days,
    transitDaysMax: days,
  })
  .refine((p) => p.handlingDaysMin <= p.handlingDaysMax && p.transitDaysMin <= p.transitDaysMax, "min must not exceed max");

export const collectionFixture = z.object({ slug, title: text(60), description: text(240) });

export const productFixture = z.object({
  slug,
  title: text(100),
  description: text(1200),
  status: z.enum(PRODUCT_STATUSES),
  shippingProfile: slug,
  variantLabel: text(20),
  collections: z.array(slug).min(1),
  brands: z.array(slug),
  variants: z
    .array(z.object({ sku: z.string().regex(/^[A-Z0-9-]{3,30}$/), title: text(40), priceCents: z.number().int().min(1).max(10_000_000), currency: z.string().regex(/^[A-Z]{3}$/) }))
    .min(1)
    .max(12),
  images: z.array(z.object({ file: imageFile, alt: text(160) })).min(1).max(8),
  compliance: z.object({
    ageGradeMin: z.number().nullable().optional(),
    batteries: z.enum(BATTERY_VALUES).nullable().optional(),
    magnets: z.boolean().nullable().optional(),
    smallParts: z.boolean().nullable().optional(),
    containsPlantMaterial: z.boolean().nullable().optional(),
    cpscRegulated: z.boolean().nullable().optional(),
    cpcFile: z.string().nullable().optional(),
    hsCode: z.string().nullable().optional(),
    countryOfOrigin: z.string().nullable().optional(),
  }),
});

export type ProductFixture = z.infer<typeof productFixture>;
export type CollectionFixture = z.infer<typeof collectionFixture>;
export type ShippingProfileFixture = z.infer<typeof shippingProfileFixture>;
