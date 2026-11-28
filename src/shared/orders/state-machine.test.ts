import { describe, expect, it } from "vitest";
import { addDays, needsExpressConsent, planDeadlines, revisedShipBy } from "./policy.ts";
import { assertTransition, canTransition, InvalidTransitionError, isFinal, ORDER_STATUSES, ORDER_STATUS_LABELS, TRANSITIONS } from "./state-machine.ts";

// The allowed moves, written out edge by edge from the lifecycle chart in BUILD_PLAN Section 2.
const ALLOWED = new Set([
  "paid>placing",
  "placing>awaitingVendor",
  "placing>needsAttention",
  "awaitingVendor>vendorConfirmed",
  "awaitingVendor>needsAttention",
  "needsAttention>placing",
  "needsAttention>refunded",
  "vendorConfirmed>shipped",
  "vendorConfirmed>late",
  "late>shipped",
  "late>refunded",
  "shipped>delivered",
]);

describe("order state machine (OF-01)", () => {
  it("allows exactly the edges of the lifecycle and nothing else, for every pair of states", () => {
    let checked = 0;
    for (const from of ORDER_STATUSES) {
      for (const to of ORDER_STATUSES) {
        checked++;
        expect(canTransition(from, to), `${from} -> ${to}`).toBe(ALLOWED.has(`${from}>${to}`));
      }
    }
    expect(checked).toBe(ORDER_STATUSES.length ** 2);
    expect(ALLOWED.size).toBe(Object.values(TRANSITIONS).reduce((n, to) => n + to.length, 0));
  });

  it("treats delivered and refunded as final and every other state as having a way out", () => {
    expect(ORDER_STATUSES.filter(isFinal)).toEqual(["delivered", "refunded"]);
  });

  it("reaches every state from paid", () => {
    const seen = new Set<string>(["paid"]);
    const queue = ["paid"] as (typeof ORDER_STATUSES)[number][];
    while (queue.length) for (const next of TRANSITIONS[queue.pop()!]) if (!seen.has(next)) (seen.add(next), queue.push(next));
    expect([...seen].sort()).toEqual([...ORDER_STATUSES].sort());
  });

  it("refuses an unknown state and a forbidden move with a typed error", () => {
    expect(() => assertTransition("paid", "shipped")).toThrow(InvalidTransitionError);
    expect(() => assertTransition("refunded", "paid")).toThrow(/cannot move from refunded to paid/);
    expect(() => assertTransition("nope", "paid")).toThrow(InvalidTransitionError);
    expect(() => assertTransition("paid", "placing")).not.toThrow();
  });

  it("has a customer-facing label for every state", () => {
    for (const status of ORDER_STATUSES) expect(ORDER_STATUS_LABELS[status].length).toBeGreaterThan(0);
    expect(ORDER_STATUS_LABELS.paid).toBe("Order received");
  });
});

describe("shipping promise dates (FTC notes, BUSINESS_NOTES 2.6)", () => {
  const ordered = "2026-01-05T10:00:00.000Z";

  it("sets the internal ship-by date before the promised date", () => {
    const d = planDeadlines(ordered, 4);
    expect(d.promisedShipBy).toBe("2026-01-09T10:00:00.000Z");
    expect(d.shipBy).toBe("2026-01-07T10:00:00.000Z");
    expect(Date.parse(d.shipBy)).toBeLessThan(Date.parse(d.promisedShipBy));
  });

  it("never sets the internal date in the past, even for a one-day promise", () => {
    const d = planDeadlines(ordered, 1);
    expect(d.shipBy).toBe(d.promisedShipBy);
    expect(planDeadlines(ordered, 0).shipBy).toBe("2026-01-06T10:00:00.000Z");
  });

  it("gives a definite revised date within 30 days, which silence accepts; a second delay needs express consent", () => {
    const promised = "2026-01-09T10:00:00.000Z";
    const revised = revisedShipBy(promised);
    expect(revised).toBe(addDays(promised, 14));
    expect(needsExpressConsent(1, promised, revised)).toBe(false);
    expect(needsExpressConsent(2, promised, revised)).toBe(true);
    expect(needsExpressConsent(1, promised, addDays(promised, 31))).toBe(true);
  });
});
