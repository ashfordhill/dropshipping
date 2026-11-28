import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { SCENARIOS } from "../fulfillment/scenarios";
import { applyMigrations } from "../test/migrate";
import { runScenario } from "./run";
import { renderTimeline } from "./timeline";

// Run by scripts/simulate.mjs. The timeline goes to .simulate/<scenario>.md, which the script prints.
beforeAll(applyMigrations);

describe("scenario", () => {
  for (const [index, scenario] of SCENARIOS.entries()) {
    it(scenario.name, async () => {
      const run = await runScenario(env, scenario, index);
      await expect(renderTimeline(run)).toMatchFileSnapshot(`../../../.simulate/${scenario.name}.md`);
    });
  }
});
