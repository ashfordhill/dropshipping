import { describe, expect, it } from "vitest";
import { contrastRatio, readableOn } from "./color.ts";

describe("color", () => {
  it("computes WCAG contrast ratios", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    // Known reference value for #777777 on white.
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  it("picks readable text for any background", () => {
    expect(readableOn("#ffffff")).toBe("#111111");
    expect(readableOn("#000000")).toBe("#ffffff");
    for (const color of ["#b4380a", "#0b5f7a", "#ffcc00", "#808080", "#1a56a0"]) {
      expect(contrastRatio(color, readableOn(color))).toBeGreaterThanOrEqual(4.5);
    }
  });
});
