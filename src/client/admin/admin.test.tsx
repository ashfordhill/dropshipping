import { describe, expect, it } from "vitest";
import { dollarsToCents, toHttpError } from "./api";

describe("admin helpers", () => {
  it("turns typed dollars into integer cents, and refuses what is not an amount", () => {
    expect(dollarsToCents("6.40")).toBe(640);
    expect(dollarsToCents("$12")).toBe(1200);
    expect(dollarsToCents("0.5")).toBe(50);
    for (const bad of ["", "abc", "1.234", "-3", "1,5", "1e3"]) expect(dollarsToCents(bad)).toBeNull();
  });

  it("shows server issues and publish blockers as readable text and as errors keyed by field", () => {
    const error = toHttpError(422, {
      message: "This product cannot go live yet.",
      blockers: [{ field: "hsCode", message: "HS code is required before publishing." }],
      issues: [{ path: "variants.0.sku", message: "SKUs must be different." }],
    });
    expect(error.message).toContain("This product cannot go live yet.");
    expect(error.message).toContain("HS code is required");
    expect(error.status).toBe(422);
    expect(error.body.errors).toEqual({ hsCode: "HS code is required before publishing.", variants: [{ sku: "SKUs must be different." }] });
    expect(toHttpError(500, null).message).toBe("The server answered 500.");
  });
});
