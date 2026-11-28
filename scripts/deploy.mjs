// Builds and deploys one environment from the owner's machine (AD-04: CI never deploys).
//
//   npm run deploy:preview [-- --dry-run]
//   npm run deploy:production [-- --dry-run] [-- --yes]
//
// A dry run builds and runs `wrangler deploy --dry-run`: nothing is uploaded and no real database id is needed.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { assertRealDatabaseId, checkBuiltConfig, cleanBuildEnv, confirmProduction, parseTargetArgs, readWranglerConfig } from "./lib/targets.mjs";

function run(command, args, env) {
  const result = spawnSync(command, args, { stdio: "inherit", env });
  if (result.status !== 0) throw new Error(`${command} ${args.slice(0, 2).join(" ")} failed`);
}

export async function main(argv) {
  const { env, dryRun, yes } = parseTargetArgs(argv);
  if (!dryRun) {
    assertRealDatabaseId(readWranglerConfig(), env);
    await confirmProduction(env, { yes });
  }

  const { env: buildEnv, dropped } = cleanBuildEnv(process.env, env);
  if (dropped.length > 0) console.warn(`deploy: ignoring ${dropped.join(", ")} from your shell; a deploy takes its settings from wrangler.jsonc.`);

  console.log(`deploy: building ${env}${dryRun ? " (dry run)" : ""}`);
  run("npm", ["run", "build"], buildEnv);

  const built = JSON.parse(readFileSync("dist/worker/wrangler.json", "utf8"));
  const problems = checkBuiltConfig(built, env);
  if (problems.length > 0) throw new Error(`The build is not safe to deploy:\n  ${problems.join("\n  ")}`);

  run("npx", ["wrangler", "deploy", ...(dryRun ? ["--dry-run"] : [])], buildEnv);
  console.log(dryRun ? `deploy: dry run for ${env} passed` : `deploy: ${env} is live. Next: npm run smoke -- https://<${env}-domain>`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
