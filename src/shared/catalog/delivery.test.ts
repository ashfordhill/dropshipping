import { describe, expect, it } from "vitest";
import { deliveryWindow, formatDeliveryRange } from "./delivery.ts";

const profile = { name: "Tracked, duties paid", handlingDaysMin: 2, handlingDaysMax: 4, transitDaysMin: 7, transitDaysMax: 15 };

describe("deliveryWindow (CT-04)", () => {
  it("adds handling and transit to the order date", () => {
    const window = deliveryWindow(profile, new Date("2026-11-22T23:30:00Z"));
    expect(window).toEqual({ profileName: "Tracked, duties paid", minDays: 9, maxDays: 19, earliest: "2026-12-01", latest: "2026-12-11" });
  });
  it("rolls over month and year ends", () => {
    expect(deliveryWindow(profile, new Date("2026-12-25T00:00:00Z")).latest).toBe("2027-01-13");
  });
  it("formats a range", () => {
    expect(formatDeliveryRange({ earliest: "2026-12-01", latest: "2026-12-11" })).toBe("Dec 1 to Dec 11");
    expect(formatDeliveryRange({ earliest: "2026-12-01", latest: "2026-12-01" })).toBe("Dec 1");
  });
});
