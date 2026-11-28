import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without types
import { chooseScenarios, scenarioNames } from "./simulate.mjs";

describe("npm run simulate", () => {
  it("lists the eight scenarios from the fixtures", () => {
    expect(scenarioNames()).toHaveLength(8);
  });
  it("takes a name, several names, or all", () => {
    expect(chooseScenarios(["happy-path"])).toEqual(["happy-path"]);
    expect(chooseScenarios(["all"])).toEqual(scenarioNames());
    expect(chooseScenarios(["--flag", "lost-parcel", "customs-hold"])).toEqual(["lost-parcel", "customs-hold"]);
  });
  it("explains itself when the name is missing or wrong", () => {
    expect(() => chooseScenarios([])).toThrow(/Name a scenario/);
    expect(() => chooseScenarios(["nope"])).toThrow(/Unknown scenario nope.*happy-path/);
  });
});
