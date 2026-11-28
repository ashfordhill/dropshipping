import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planWaits } from "../../worker/simulator/plan.ts";
import { parseScenario } from "./scenario.ts";

const DIR = "fixtures/scenarios";
const files = readdirSync(DIR).filter((f) => f.endsWith(".yaml")).sort();
const REQUIRED = ["customs-hold", "happy-path", "late-then-cancelled", "lost-parcel", "out-of-stock", "partial-shipment", "price-increase", "vendor-silent"];
const ORDERED = "2026-01-05T10:00:00.000Z";

describe("scenario files (OF-08)", () => {
  it("has every scenario the plan names", () => {
    expect(files.map((f) => f.replace(/\.yaml$/, ""))).toEqual(REQUIRED);
  });

  it("registers every file in the Worker's scenario list", () => {
    const source = readFileSync("src/worker/fulfillment/scenarios.ts", "utf8");
    for (const file of files) expect(source, file).toContain(`fixtures/scenarios/${file}?raw`);
  });

  for (const file of files) {
    it(`${file} parses, is named after its file, and has a readable title and summary`, () => {
      const scenario = parseScenario(readFileSync(`${DIR}/${file}`, "utf8"));
      expect(`${scenario.name}.yaml`).toBe(file);
      expect(scenario.title.length).toBeGreaterThan(10);
      expect(scenario.summary.length).toBeGreaterThan(40);
      expect(() => planWaits(scenario, ORDERED)).not.toThrow();
    });
  }

  it("rejects a scenario with a made-up field value", () => {
    expect(() => parseScenario("name: x\ntitle: t\nsummary: s\nlines: []\nvendors: { primary: {} }\n")).toThrow();
    expect(() => parseScenario("name: x\ntitle: t\nsummary: s\nlines: [{ sku: A, quantity: 1 }]\nvendors: { primary: { place: [{ status: rejected, reason: bored }] } }\n")).toThrow();
  });
});

describe("the wait plan follows the workflow's own dates", () => {
  const plan = (name: string) => planWaits(parseScenario(readFileSync(`${DIR}/${name}.yaml`, "utf8")), ORDERED);

  it("happy path: confirm, ship, deliver, no timeouts", () => {
    const p = plan("happy-path");
    expect(p.events.map((e) => e.step)).toEqual(["wait-confirmed-1", "wait-shipped-1", "wait-delivered"]);
    expect(p.timeouts).toEqual([]);
  });

  it("vendor silent: the confirmation and the operator both time out", () => {
    expect(plan("vendor-silent").timeouts.map((t) => t.step)).toEqual(["wait-confirmed-1", "wait-operator-1"]);
  });

  it("late then cancelled: the first ship wait times out and the customer cancels after the notice", () => {
    const p = plan("late-then-cancelled");
    expect(p.timeouts.map((t) => t.step)).toEqual(["wait-shipped-1"]);
    expect(p.customerCancelAt).toBe("2026-01-08T10:00:00.000Z");
  });

  it("price increase: the operator retries, so placement happens twice and confirmation waits once more", () => {
    expect(plan("price-increase").events.map((e) => e.step)).toEqual(["wait-operator-1", "wait-confirmed-2", "wait-shipped-1", "wait-delivered"]);
  });

  it("lost parcel: delivery times out; customs hold: delivery arrives inside the 60 days", () => {
    expect(plan("lost-parcel").timeouts.map((t) => t.step)).toEqual(["wait-delivered"]);
    expect(plan("customs-hold").events.at(-1)).toMatchObject({ step: "wait-delivered" });
  });

  it("partial shipment: two parcels use two waits", () => {
    expect(plan("partial-shipment").events.filter((e) => e.type === "shipped").map((e) => e.step)).toEqual(["wait-shipped-1", "wait-shipped-2"]);
  });
});
