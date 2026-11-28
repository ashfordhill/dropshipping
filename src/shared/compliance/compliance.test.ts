import { describe, expect, it } from "vitest";
import { canPublish, complianceBadges, type ComplianceInput } from "./index.ts";

const complete: ComplianceInput = {
  ageGradeMin: 14,
  batteries: "none",
  magnets: false,
  smallParts: false,
  containsPlantMaterial: false,
  cpscRegulated: false,
  cpcFile: null,
  hsCode: "9503.00",
  countryOfOrigin: "CN",
};

const codes = (input: ComplianceInput) => {
  const result = canPublish(input);
  return result.ok ? [] : result.blockers.map((b) => `${b.code}:${b.field}`);
};

describe("canPublish (CT-03)", () => {
  it("allows a complete 14+ product without a CPC", () => {
    expect(canPublish(complete)).toEqual({ ok: true });
  });

  it.each(["ageGradeMin", "batteries", "magnets", "smallParts", "containsPlantMaterial", "cpscRegulated", "hsCode", "countryOfOrigin"] as const)(
    "blocks when %s is missing",
    (field) => {
      expect(codes({ ...complete, [field]: null })).toEqual([`missing_field:${field}`]);
      const without = { ...complete };
      delete without[field];
      expect(codes(without)).toEqual([`missing_field:${field}`]);
    },
  );

  it("treats a blank string as missing", () => {
    expect(codes({ ...complete, hsCode: "  " })).toEqual(["missing_field:hsCode"]);
  });

  it("blocks an empty product with every missing field", () => {
    expect(codes({}).length).toBe(8);
  });

  it("blocks ages 12 and under without a CPC, and allows them with one", () => {
    expect(codes({ ...complete, ageGradeMin: 12 })).toEqual(["cpc_required:cpcFile"]);
    expect(codes({ ...complete, ageGradeMin: 0 })).toEqual(["cpc_required:cpcFile"]);
    expect(codes({ ...complete, ageGradeMin: 8, cpcFile: " " })).toEqual(["cpc_required:cpcFile"]);
    expect(canPublish({ ...complete, ageGradeMin: 8, cpcFile: "cpc/demo-0001.pdf" })).toEqual({ ok: true });
    expect(canPublish({ ...complete, ageGradeMin: 13 })).toEqual({ ok: true });
  });

  it("never publishes plant, seed or soil content, even with a CPC", () => {
    expect(codes({ ...complete, containsPlantMaterial: true })).toEqual(["plant_material:containsPlantMaterial"]);
    expect(codes({ ...complete, containsPlantMaterial: true, ageGradeMin: 8, cpcFile: "cpc/x.pdf" })).toEqual([
      "plant_material:containsPlantMaterial",
    ]);
  });

  it("rejects malformed values", () => {
    expect(codes({ ...complete, ageGradeMin: 14.5 })).toEqual(["invalid_field:ageGradeMin"]);
    expect(codes({ ...complete, ageGradeMin: -1 })).toEqual(["invalid_field:ageGradeMin"]);
    expect(codes({ ...complete, batteries: "lots" as never })).toEqual(["invalid_field:batteries"]);
    expect(codes({ ...complete, hsCode: "12" })).toEqual(["invalid_field:hsCode"]);
    expect(codes({ ...complete, countryOfOrigin: "china" })).toEqual(["invalid_field:countryOfOrigin"]);
  });

  it("accepts HS codes with dots or digits only", () => {
    for (const code of ["950300", "9503.00", "9503.00.00", "9503000000"]) {
      expect(canPublish({ ...complete, hsCode: code })).toEqual({ ok: true });
    }
  });
});

describe("complianceBadges", () => {
  it("lists shopper-facing facts and hides internal ones", () => {
    const badges = complianceBadges({ ...complete, batteries: "included", magnets: true, smallParts: true, cpscRegulated: true, cpcFile: "secret.pdf" });
    expect(badges.map((b) => b.label)).toEqual([
      "Ages 14+",
      "Batteries included",
      "Contains magnets",
      "Small parts",
      "CPSC-regulated product",
      "Made in CN",
    ]);
    expect(JSON.stringify(badges)).not.toContain("secret");
  });
});
