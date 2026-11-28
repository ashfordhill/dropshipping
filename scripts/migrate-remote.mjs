// Applies the SQL migrations to a deployed environment's D1 database.
//
//   npm run db:migrate:remote -- <preview|production> [--yes]
//
// `-c wrangler.jsonc` is explicit because a build leaves a generated config for one environment behind.
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { assertRealDatabaseId, confirmProduction, parseTargetArgs, readWranglerConfig } from "./lib/targets.mjs";

export async function main(argv) {
  const { env, yes } = parseTargetArgs(argv, ["--yes"]);
  assertRealDatabaseId(readWranglerConfig(), env);
  await confirmProduction(env, { yes, action: "migrate the database of" });
  const result = spawnSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "-c", "wrangler.jsonc", "--env", env, "--remote"], { stdio: "inherit" });
  if (result.status !== 0) throw new Error("wrangler d1 migrations apply failed");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
