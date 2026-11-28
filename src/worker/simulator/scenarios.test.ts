import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { SCENARIOS } from "../fulfillment/scenarios";
import { applyMigrations } from "../test/migrate";
import { runScenario } from "./run";
import { renderTimeline } from "./timeline";

beforeAll(applyMigrations);

describe("vendor scenarios run through the real workflow (OF-08)", () => {
  for (const [index, scenario] of SCENARIOS.entries()) {
    it(`${scenario.name}`, async () => {
      const run = await runScenario(env, scenario, index);
      await expect(renderTimeline(run)).toMatchFileSnapshot(`../../../.docs/scenarios/${scenario.name}.md`);
    }, 30_000);
  }
});
