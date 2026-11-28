import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without types
import { buildPushPlan } from "./brand-push.mjs";

function copyDemo(): string {
  const dir = mkdtempSync(join(tmpdir(), "brand-pack-"));
  cpSync("fixtures/brands/demo", dir, { recursive: true });
  return dir;
}

describe("brand-push", () => {
  it("plans an upsert and the R2 keys for a valid pack", () => {
    const plan = buildPushPlan("fixtures/brands/demo", new Date("2026-01-01T00:00:00Z"));
    expect(plan.slug).toBe("demo");
    expect(plan.sql).toContain("INSERT INTO brands");
    expect(plan.sql).toContain("ON CONFLICT(slug) DO UPDATE");
    expect(plan.sql).toContain("2026-01-01T00:00:00.000Z");
    expect(plan.assets.map((a: { key: string }) => a.key)).toEqual(["brands/demo/logo.svg", "brands/demo/favicon.svg"]);
  });

  it("escapes single quotes in the SQL", () => {
    const dir = copyDemo();
    const config = JSON.parse(readFileSync(join(dir, "brand.json"), "utf8"));
    config.tagline = "It's bright";
    writeFileSync(join(dir, "brand.json"), JSON.stringify(config));
    expect(buildPushPlan(dir).sql).toContain("It''s bright");
  });

  it("refuses a pack with invalid brand data", () => {
    const dir = copyDemo();
    writeFileSync(join(dir, "brand.json"), JSON.stringify({ slug: "demo" }));
    expect(() => buildPushPlan(dir)).toThrow(/brand\.json is invalid/);
  });

  it("refuses a pack with a missing asset or no brand.json", () => {
    const dir = copyDemo();
    rmSync(join(dir, "logo.svg"));
    expect(() => buildPushPlan(dir)).toThrow(/logo\.svg/);
    expect(() => buildPushPlan(mkdtempSync(join(tmpdir(), "empty-")))).toThrow(/No brand\.json/);
  });
});
