import { NEUTRAL_BRAND } from "../../shared/brand/neutral.ts";
import type { BrandConfig } from "../../shared/brand/schema.ts";

export const playfulBrand: BrandConfig = {
  ...NEUTRAL_BRAND,
  slug: "test-playful",
  name: "Playful Test Shop",
  layoutPreset: "playful",
  assets: { logo: "logo.svg", favicon: "favicon.svg" },
  theme: {
    palette: { primary: "#b4380a", secondary: "#6b4f1d", background: "#fff8e7", surface: "#ffffff", text: "#2b2118" },
    fonts: { heading: "Trebuchet MS, sans-serif", body: "Verdana, sans-serif" },
    cornerRadius: 20,
  },
  seo: { title: "Playful Test Shop | Gadgets", description: "Playful" },
  home: [
    { type: "hero", headline: "Playful headline", subhead: "Playful subhead", ctaLabel: "Go", ctaHref: "#collections" },
    { type: "collectionGrid", id: "collections", title: "Collections", items: [{ slug: "one", label: "Tile one", blurb: "First tile" }] },
    { type: "trustBadges", items: [{ label: "Duties included", detail: "No surprises." }] },
    { type: "productGrid", title: "New arrivals", productSlugs: [], emptyMessage: "Products are on their way." },
    { type: "story", title: "Our story", body: "A made-up story." },
    { type: "newsletter", title: "Stay in touch", body: "Sign up soon.", buttonLabel: "Join" },
  ],
  social: { instagram: "https://www.instagram.com/test.example" },
  footerNote: "Fictional brand.",
};

export const cleanBrand: BrandConfig = {
  ...NEUTRAL_BRAND,
  slug: "test-clean",
  name: "Clean Test Studio",
  layoutPreset: "clean",
  theme: {
    palette: { primary: "#0b5f7a", secondary: "#4a5a68", background: "#ffffff", surface: "#f3f5f7", text: "#14202b" },
    fonts: { heading: "Georgia, serif", body: "Arial, sans-serif" },
    cornerRadius: 4,
  },
  seo: { title: "Clean Test Studio | Tools", description: "Clean" },
  home: [{ type: "hero", headline: "Clean headline", subhead: "Clean subhead", ctaLabel: "See more", ctaHref: "/policies/contact" }],
};
