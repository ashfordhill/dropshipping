import { describe, expect, it } from "vitest";
import { NEUTRAL_BRAND } from "./neutral.ts";
import { brandAssetKey, brandAssetUrl, parseBrandConfig } from "./schema.ts";

function issuesFor(change: (brand: Record<string, any>) => void): string[] {
  const brand = structuredClone(NEUTRAL_BRAND) as Record<string, any>;
  change(brand);
  const parsed = parseBrandConfig(brand);
  return parsed.ok ? [] : parsed.issues;
}

describe("BrandConfig schema", () => {
  it("accepts the neutral brand", () => {
    expect(parseBrandConfig(NEUTRAL_BRAND).ok).toBe(true);
  });

  it("rejects non-objects and empty input", () => {
    expect(parseBrandConfig(null).ok).toBe(false);
    expect(parseBrandConfig({}).ok).toBe(false);
  });

  it.each([
    ["a bad color", (b: any) => (b.theme.palette.primary = "red"), "theme.palette.primary"],
    ["a font stack that could break out of CSS", (b: any) => (b.theme.fonts.body = "Arial;}</style>"), "theme.fonts.body"],
    ["an uppercase hostname", (b: any) => (b.hostnames = ["Shop.Example.test"]), "hostnames.0"],
    ["a hostname with a port", (b: any) => (b.hostnames = ["shop.test:8787"]), "hostnames.0"],
    ["no hostnames", (b: any) => (b.hostnames = []), "hostnames"],
    ["a bad order prefix", (b: any) => (b.orderPrefix = "ab1"), "orderPrefix"],
    ["an unknown layout preset", (b: any) => (b.layoutPreset = "fancy"), "layoutPreset"],
    ["an asset path with a folder", (b: any) => (b.assets.logo = "../logo.svg"), "assets.logo"],
    ["an unknown section type", (b: any) => b.home.push({ type: "carousel" }), "home"],
    ["a hero link to another site", (b: any) => (b.home[0].ctaHref = "https://elsewhere.test"), "home.0.ctaHref"],
    ["no sections", (b: any) => (b.home = []), "home"],
    ["a missing policy", (b: any) => delete b.policies.returns, "policies.returns"],
    ["no markets", (b: any) => (b.markets = []), "markets"],
    ["an http social link", (b: any) => (b.social = { instagram: "http://x.test" }), "social.instagram"],
    ["a statement descriptor with symbols", (b: any) => (b.statementDescriptorSuffix = "A*B"), "statementDescriptorSuffix"],
  ])("rejects %s", (_name, change, path) => {
    const issues = issuesFor(change);
    expect(issues.some((issue) => issue.startsWith(path))).toBe(true);
  });

  it("rejects palettes whose text cannot be read (WCAG AA)", () => {
    const issues = issuesFor((b) => (b.theme.palette.text = "#cccccc"));
    expect(issues.some((issue) => issue.includes("theme.palette.text") && issue.includes("contrast"))).toBe(true);
    expect(issuesFor((b) => (b.theme.palette.primary = "#ffee00")).some((i) => i.includes("theme.palette.primary"))).toBe(true);
  });

  it("names asset URLs and R2 keys consistently", () => {
    expect(brandAssetUrl("demo", "logo.svg")).toBe("/api/media/brands/demo/logo.svg");
    expect(brandAssetKey("demo", "logo.svg")).toBe("brands/demo/logo.svg");
  });
});
