import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NEUTRAL_BRAND } from "./neutral.ts";
import { parseBrandConfig } from "./schema.ts";

const root = "fixtures/brands";
const slugs = readdirSync(root);

describe("demo brand fixtures", () => {
  it("includes demo and demo-alt", () => {
    expect(slugs).toEqual(expect.arrayContaining(["demo", "demo-alt"]));
  });

  it.each(slugs)("%s is valid and has its assets", (slug) => {
    const data = JSON.parse(readFileSync(`${root}/${slug}/brand.json`, "utf8"));
    const parsed = parseBrandConfig(data);
    expect(parsed.ok, parsed.ok ? "" : parsed.issues.join("; ")).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.brand.slug).toBe(slug);
    for (const file of [parsed.brand.assets.logo, parsed.brand.assets.favicon]) {
      expect(file).toBeTruthy();
      expect(existsSync(`${root}/${slug}/${file}`)).toBe(true);
      expect(readFileSync(`${root}/${slug}/${file}`, "utf8")).toContain("<svg");
    }
  });

  it("the two brands differ in look, copy and hostnames but share one schema", () => {
    const [a, b] = ["demo", "demo-alt"].map((slug) => {
      const parsed = parseBrandConfig(JSON.parse(readFileSync(`${root}/${slug}/brand.json`, "utf8")));
      if (!parsed.ok) throw new Error("fixture invalid");
      return parsed.brand;
    });
    expect(a?.layoutPreset).not.toBe(b?.layoutPreset);
    expect(a?.theme.palette.primary).not.toBe(b?.theme.palette.primary);
    expect(a?.orderPrefix).not.toBe(b?.orderPrefix);
    expect(a?.hostnames.some((h) => b?.hostnames.includes(h))).toBe(false);
  });

  it("do not share a name with the neutral brand", () => {
    for (const slug of slugs) {
      const data = JSON.parse(readFileSync(`${root}/${slug}/brand.json`, "utf8"));
      expect(data.name).not.toBe(NEUTRAL_BRAND.name);
    }
  });
});
