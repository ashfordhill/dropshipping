import type { BrandConfig } from "./schema.ts";

// BT-05: used whenever brand data is missing or invalid. It names no brand.
const page = (title: string) => ({ title, markdown: "# " + title + "\n\nThis page is not available yet." });

export const NEUTRAL_BRAND: BrandConfig = {
  slug: "neutral",
  name: "Store",
  tagline: "",
  hostnames: ["neutral.invalid"],
  orderPrefix: "NEU",
  layoutPreset: "clean",
  theme: {
    palette: {
      primary: "#1a56a0",
      secondary: "#57606a",
      background: "#ffffff",
      surface: "#f6f8fa",
      text: "#1f2328",
    },
    fonts: { heading: "Arial, Helvetica, sans-serif", body: "Arial, Helvetica, sans-serif" },
    cornerRadius: 4,
  },
  assets: {},
  seo: { title: "Store", description: "Online store." },
  home: [
    {
      type: "hero",
      headline: "Welcome",
      subhead: "This store is getting ready.",
      ctaLabel: "Contact us",
      ctaHref: "/policies/contact",
    },
  ],
  footerNote: "",
  policies: {
    terms: page("Terms"),
    privacy: page("Privacy"),
    shipping: page("Shipping"),
    returns: page("Returns"),
    contact: page("Contact"),
  },
  checkout: {
    displayName: "Store",
    primaryColor: "#1a56a0",
    buttonColor: "#1a56a0",
    fontFamily: "default",
    borderStyle: "rounded",
  },
  markets: ["US"],
  statementDescriptorSuffix: "STORE",
  social: {},
};
