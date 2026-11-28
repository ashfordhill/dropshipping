import { z } from "zod";
import { contrastRatio } from "./color.ts";

// BT-01: BrandConfig covers the fields in BUILD_PLAN Section 2 ("Multi-brand model")
// and is validated by Zod. Every value that is later written into inline CSS or an
// HTML attribute is constrained here so a brand pack cannot inject markup.

export const LAYOUT_PRESET_NAMES = ["playful", "clean"] as const;
export const POLICY_SLUGS = ["terms", "privacy", "shipping", "returns", "contact"] as const;
export type PolicySlug = (typeof POLICY_SLUGS)[number];

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a #rrggbb color");
const fontStack = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9 ,'-]+$/, "Font stacks may only contain letters, digits, spaces, commas, quotes and hyphens");
const hostname = z
  .string()
  .max(253)
  .regex(
    /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/,
    "Use a lowercase hostname without a port",
  );
const slug = z.string().min(1).max(40).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, digits and hyphens");
const assetFile = z
  .string()
  .max(80)
  .regex(/^[a-z0-9][a-z0-9._-]*\.(svg|png|webp|jpg)$/, "Use a plain file name ending in svg, png, webp or jpg");
const internalHref = z.string().max(200).regex(/^[/#][A-Za-z0-9\-._~/#?=&]*$/, "Use an internal path or #anchor");
const httpsUrl = z.string().max(200).regex(/^https:\/\/[^\s"'<>]+$/, "Use an https URL");
const text = (max: number) => z.string().trim().min(1).max(max);

const sectionId = z
  .string()
  .regex(/^[a-z][a-z0-9-]*$/)
  .max(40)
  .optional();

export const sectionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("hero"),
    id: sectionId,
    headline: text(100),
    subhead: text(240),
    ctaLabel: text(30),
    ctaHref: internalHref,
  }),
  z.object({
    type: z.literal("collectionGrid"),
    id: sectionId,
    title: text(80),
    items: z.array(z.object({ slug, label: text(40), blurb: text(120) })).min(1).max(8),
  }),
  z.object({
    type: z.literal("productGrid"),
    id: sectionId,
    title: text(80),
    productSlugs: z.array(slug).max(12).default([]),
    emptyMessage: text(160),
  }),
  z.object({
    type: z.literal("story"),
    id: sectionId,
    title: text(80),
    body: text(1200),
  }),
  z.object({
    type: z.literal("trustBadges"),
    id: sectionId,
    items: z.array(z.object({ label: text(40), detail: text(120) })).min(1).max(4),
  }),
  z.object({
    type: z.literal("newsletter"),
    id: sectionId,
    title: text(80),
    body: text(200),
    buttonLabel: text(20),
  }),
]);

const policySchema = z.object({ title: text(60), markdown: text(20000) });

const MIN_TEXT_CONTRAST = 4.5;

export const brandConfigSchema = z
  .object({
    slug,
    name: text(40),
    tagline: z.string().trim().max(120),
    hostnames: z.array(hostname).min(1).max(10),
    orderPrefix: z.string().regex(/^[A-Z]{2,5}$/, "Use 2 to 5 capital letters"),
    layoutPreset: z.enum(LAYOUT_PRESET_NAMES),
    theme: z.object({
      palette: z.object({
        primary: hexColor,
        secondary: hexColor,
        background: hexColor,
        surface: hexColor,
        text: hexColor,
      }),
      fonts: z.object({ heading: fontStack, body: fontStack }),
      cornerRadius: z.number().int().min(0).max(28),
    }),
    assets: z.object({ logo: assetFile.optional(), favicon: assetFile.optional() }),
    seo: z.object({ title: text(70), description: text(200) }),
    home: z.array(sectionSchema).min(1).max(12),
    footerNote: z.string().trim().max(200),
    policies: z.object({
      terms: policySchema,
      privacy: policySchema,
      shipping: policySchema,
      returns: policySchema,
      contact: policySchema,
    }),
    checkout: z.object({
      displayName: text(40),
      primaryColor: hexColor,
      buttonColor: hexColor,
      fontFamily: z.enum(["default", "inter", "lato"]),
      borderStyle: z.enum(["pill", "rounded", "rectangular"]),
    }),
    markets: z.array(z.string().regex(/^[A-Z]{2}$/, "Use ISO 3166-1 alpha-2 codes")).min(1).max(20),
    statementDescriptorSuffix: z.string().regex(/^[A-Za-z0-9 ]{1,12}$/, "Use 1 to 12 letters, digits or spaces"),
    social: z.object({
      instagram: httpsUrl.optional(),
      facebook: httpsUrl.optional(),
      tiktok: httpsUrl.optional(),
    }),
  })
  .superRefine((brand, ctx) => {
    // WCAG 2.2 AA (P-04): every text color must read on every surface it is drawn on.
    const { palette } = brand.theme;
    const pairs: [string, string, string][] = [
      ["text", palette.text, palette.background],
      ["text", palette.text, palette.surface],
      ["primary", palette.primary, palette.background],
      ["primary", palette.primary, palette.surface],
      ["secondary", palette.secondary, palette.background],
      ["secondary", palette.secondary, palette.surface],
    ];
    for (const [name, fg, bg] of pairs) {
      if (contrastRatio(fg, bg) < MIN_TEXT_CONTRAST) {
        ctx.addIssue({
          code: "custom",
          path: ["theme", "palette", name],
          message: `${name} needs a contrast ratio of at least ${MIN_TEXT_CONTRAST}:1 against ${bg}`,
        });
      }
    }
  });

export type BrandConfig = z.infer<typeof brandConfigSchema>;
export type BrandSection = BrandConfig["home"][number];
export type LayoutPresetName = (typeof LAYOUT_PRESET_NAMES)[number];

export type ParsedBrand = { ok: true; brand: BrandConfig } | { ok: false; issues: string[] };

export function parseBrandConfig(input: unknown): ParsedBrand {
  const result = brandConfigSchema.safeParse(input);
  if (result.success) return { ok: true, brand: result.data };
  return {
    ok: false,
    issues: result.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`),
  };
}

export function brandAssetUrl(brandSlug: string, file: string): string {
  return `/api/media/brands/${brandSlug}/${file}`;
}

export function brandAssetKey(brandSlug: string, file: string): string {
  return `brands/${brandSlug}/${file}`;
}
