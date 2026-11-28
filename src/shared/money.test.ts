import { describe, expect, it } from "vitest";
import { centsToDecimal, formatMoney } from "./money.ts";

describe("money", () => {
  it("formats integer cents", () => {
    expect(formatMoney(3999, "USD")).toBe("$39.99");
    expect(formatMoney(500, "USD")).toBe("$5.00");
  });
  it("writes a plain decimal string", () => {
    expect(centsToDecimal(3999)).toBe("39.99");
    expect(centsToDecimal(5)).toBe("0.05");
    expect(centsToDecimal(1200)).toBe("12.00");
  });
});
