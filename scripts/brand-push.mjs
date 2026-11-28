// Uploads a brand pack: validates <dir>/brand.json with the same Zod schema the Worker
// uses, writes the `brands` row to D1, and puts the logo and favicon in R2.
//
//   npm run brand:push -- <dir> [--local | --remote --env=<preview|production>] [--dry-run]
//
// A pack is a folder with brand.json plus the asset files it names. The default target
// is the local database; pass --remote --env=<name> to write to that deployed environment (BUILD_PLAN "Anonymity mechanics").
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { brandAssetKey, parseBrandConfig } from "../src/shared/brand/schema.ts";
import { ENVIRONMENTS, MEDIA_BUCKETS } from "./lib/targets.mjs";

const LOCAL_BUCKET = "storefront-media";
const CONTENT_TYPES = { svg: "image/svg+xml", png: "image/png", webp: "image/webp", jpg: "image/jpeg" };

function sqlString(value) {
  return `'${value.replace(/'/g, "''")}'`;
}

/** Reads and validates a pack. Throws with a readable message on any problem. */
export function buildPushPlan(dir, now = new Date()) {
  const root = resolve(dir);
  const configPath = join(root, "brand.json");
  if (!existsSync(configPath)) throw new Error(`No brand.json in ${root}`);

  let data;
  try {
    data = JSON.parse(readFileSync(configPath, "utf8"));
  } catch {
    throw new Error("brand.json is not valid JSON");
  }
  const parsed = parseBrandConfig(data);
  if (!parsed.ok) throw new Error(`brand.json is invalid:\n  ${parsed.issues.join("\n  ")}`);
  const brand = parsed.brand;

  const assets = [];
  for (const file of [brand.assets.logo, brand.assets.favicon]) {
    if (!file) continue;
    const path = join(root, file);
    if (!existsSync(path)) throw new Error(`Asset ${file} is named in brand.json but missing from the pack`);
    assets.push({ file, path, key: brandAssetKey(brand.slug, file), contentType: CONTENT_TYPES[file.split(".").pop()] });
  }

  const sql =
    `INSERT INTO brands (slug, hostnames, config, updated_at) VALUES (` +
    `${sqlString(brand.slug)}, ${sqlString(JSON.stringify(brand.hostnames))}, ${sqlString(JSON.stringify(brand))}, ${sqlString(now.toISOString())}) ` +
    `ON CONFLICT(slug) DO UPDATE SET hostnames = excluded.hostnames, config = excluded.config, updated_at = excluded.updated_at;\n`;
  return { slug: brand.slug, sql, assets };
}

function wrangler(args) {
  const result = spawnSync("npx", ["wrangler", ...args], { stdio: "inherit" });
  if (result.status !== 0) throw new Error(`wrangler ${args.slice(0, 2).join(" ")} failed`);
}

/** Where the wrangler calls go: the local state, or one deployed environment's database and bucket. */
export function wranglerTarget(flags) {
  const remote = flags.includes("--remote");
  const envFlag = flags.find((flag) => flag.startsWith("--env="));
  const env = envFlag?.slice("--env=".length);
  if (!remote) {
    if (envFlag) throw new Error("--env is only for --remote");
    return { remote: false, bucket: LOCAL_BUCKET, args: ["--local"] };
  }
  if (!env || !ENVIRONMENTS.includes(env)) throw new Error(`--remote needs --env=${ENVIRONMENTS.join(" or --env=")}`);
  // -c wrangler.jsonc: a build leaves a generated one-environment config behind, which wrangler would pick up.
  return { remote: true, env, bucket: MEDIA_BUCKETS[env], args: ["--remote", "-c", "wrangler.jsonc", "--env", env] };
}

function main(argv) {
  const flags = argv.filter((arg) => arg.startsWith("--"));
  const dirs = argv.filter((arg) => !arg.startsWith("--"));
  const remote = flags.includes("--remote");
  const dryRun = flags.includes("--dry-run");
  let target;
  try {
    if (dirs.length !== 1 || flags.some((flag) => !["--remote", "--local", "--dry-run"].includes(flag) && !flag.startsWith("--env=")) || (remote && flags.includes("--local"))) {
      throw new Error("Usage: brand-push <dir> [--local | --remote --env=<preview|production>] [--dry-run]");
    }
    target = wranglerTarget(flags);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }

  let plan;
  try {
    plan = buildPushPlan(dirs[0]);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  console.log(`brand-push: ${plan.slug} -> ${target.remote ? `remote ${target.env}` : "local"} (${plan.assets.length} assets)`);
  if (dryRun) {
    for (const asset of plan.assets) console.log(`  would upload ${asset.key}`);
    return;
  }

  const tmp = mkdtempSync(join(tmpdir(), "brand-push-"));
  try {
    const sqlFile = join(tmp, "brand.sql");
    writeFileSync(sqlFile, plan.sql);
    wrangler(["d1", "execute", "DB", ...target.args, `--file=${sqlFile}`, "--yes"]);
    for (const asset of plan.assets) {
      wrangler(["r2", "object", "put", `${target.bucket}/${asset.key}`, `--file=${asset.path}`, `--content-type=${asset.contentType}`, ...target.args]);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
