// Replays a vendor scenario through the real order workflow, offline, and prints the timeline.
//
//   npm run simulate -- <scenario>     one scenario from fixtures/scenarios
//   npm run simulate -- all            every scenario
//   npm run simulate -- --list         the scenario names
//
// The workflow needs the Workers runtime, so this runs the scenario inside workerd with sleeps off and
// the order's own clock (OF-08). Nothing is sent anywhere and no real vendor is called. The generated
// files in .docs/scenarios are produced by `npm run scenarios:docs`.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const SCENARIO_DIR = "fixtures/scenarios";

export function scenarioNames(dir = SCENARIO_DIR) {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => f.replace(/\.yaml$/, ""))
    .sort();
}

/** Returns the names to run, or throws a readable message. */
export function chooseScenarios(args, names = scenarioNames()) {
  const wanted = args.filter((a) => !a.startsWith("--"));
  if (wanted.length === 0) throw new Error(`Name a scenario, or "all". Scenarios: ${names.join(", ")}`);
  if (wanted.length === 1 && wanted[0] === "all") return names;
  const unknown = wanted.filter((w) => !names.includes(w));
  if (unknown.length > 0) throw new Error(`Unknown scenario ${unknown.join(", ")}. Scenarios: ${names.join(", ")}`);
  return wanted;
}

function main(argv) {
  if (argv.includes("--list")) {
    console.log(scenarioNames().join("\n"));
    return;
  }
  let chosen;
  try {
    chosen = chooseScenarios(argv);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
  rmSync(".simulate", { recursive: true, force: true });
  const pattern = chosen.length === scenarioNames().length ? "scenario" : `scenario (${chosen.join("|")})$`;
  const result = spawnSync("npx", ["vitest", "run", "--config", "vitest.simulate.config.ts", "-t", pattern, "-u"], { stdio: ["ignore", "ignore", "inherit"] });
  for (const name of chosen) {
    const file = join(".simulate", `${name}.md`);
    if (!existsSync(file)) {
      console.error(`No timeline was produced for ${name}.`);
      process.exit(1);
    }
    console.log(readFileSync(file, "utf8"));
  }
  rmSync(".simulate", { recursive: true, force: true });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
