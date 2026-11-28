// Shared helpers for the deploy scripts. The two deployed environments live in wrangler.jsonc ("preview"
// and "production"); nothing here knows a real domain, account, or secret.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

export const ENVIRONMENTS = ["preview", "production"];
export const PLACEHOLDER_DATABASE_ID = "00000000-0000-4000-8000-000000000000";
export const MEDIA_BUCKETS = { preview: "storefront-media-preview", production: "storefront-media-production" };
// Variables that change what a build bakes in. A deploy must come from wrangler.jsonc alone.
export const BUILD_OVERRIDES = ["APP_ENV", "PAYMENTS_MODE", "OPERATOR_EMAIL", "CJ_API_KEY", "CJ_API_BASE", "TURNSTILE_SECRET_KEY", "TURNSTILE_API_BASE"];

/** Strips // and /* comments from JSONC text and parses it. */
export function parseJsonc(input) {
  let out = "";
  let inString = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    const next = input[i + 1];
    if (inString) {
      out += char;
      if (char === "\\") {
        out += next ?? "";
        i += 1;
      } else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
    } else if (char === "/" && next === "/") {
      while (i < input.length && input[i] !== "\n") i += 1;
      i -= 1;
    } else if (char === "/" && next === "*") {
      i += 2;
      while (i < input.length && !(input[i] === "*" && input[i + 1] === "/")) i += 1;
      i += 1;
    } else out += char;
  }
  return JSON.parse(out);
}

export function readWranglerConfig(path = "wrangler.jsonc") {
  return parseJsonc(readFileSync(path, "utf8"));
}

/** Splits argv into the environment name, flags, and anything left over. Throws on a bad environment. */
export function parseTargetArgs(argv, allowedFlags = ["--dry-run", "--yes"]) {
  const flags = argv.filter((arg) => arg.startsWith("--"));
  const rest = argv.filter((arg) => !arg.startsWith("--"));
  const unknown = flags.filter((flag) => !allowedFlags.includes(flag));
  if (unknown.length > 0) throw new Error(`Unknown option: ${unknown.join(", ")}`);
  if (rest.length !== 1 || !ENVIRONMENTS.includes(rest[0])) {
    throw new Error(`Name one environment: ${ENVIRONMENTS.join(" or ")}`);
  }
  return { env: rest[0], dryRun: flags.includes("--dry-run"), yes: flags.includes("--yes") };
}

/** The D1 database id the environment would deploy to, or undefined when it is missing. */
export function databaseIdFor(config, env) {
  return config.env?.[env]?.d1_databases?.find((db) => db.binding === "DB")?.database_id;
}

export function assertRealDatabaseId(config, env) {
  const id = databaseIdFor(config, env);
  if (!id || id === PLACEHOLDER_DATABASE_ID) {
    throw new Error(
      `wrangler.jsonc still has the placeholder D1 id for "${env}". Create the database and paste its id there on your machine (see .docs/DEPLOY.md); do not commit it.`,
    );
  }
}

/** Production asks first: type the environment name. `--yes` skips the question; no terminal means refuse. */
export async function confirmProduction(env, { yes, input = process.stdin, output = process.stdout, action = "deploy" } = {}) {
  if (env !== "production" || yes) return;
  if (!input.isTTY) throw new Error(`Refusing to ${action} production without a terminal. Run it yourself, or pass --yes.`);
  const rl = createInterface({ input, output });
  try {
    const answer = await rl.question(`This will ${action} to PRODUCTION. Type "production" to continue: `);
    if (answer.trim() !== "production") throw new Error("Not confirmed. Nothing was done.");
  } finally {
    rl.close();
  }
}

/** The shell environment for a build: the caller's, minus anything that would change the baked-in settings. */
export function cleanBuildEnv(source, env) {
  const clean = { ...source, CLOUDFLARE_ENV: env };
  const dropped = [];
  for (const name of BUILD_OVERRIDES) {
    if (clean[name] !== undefined) {
      dropped.push(name);
      delete clean[name];
    }
  }
  return { env: clean, dropped };
}

/** Problems in the Worker config the build produced for a deploy. Empty means safe to deploy. */
export function checkBuiltConfig(built, env) {
  const problems = [];
  if (built.name !== `storefront-${env}`) problems.push(`built Worker is "${built.name}", expected "storefront-${env}"`);
  if (built.vars?.APP_ENV !== "production") problems.push("APP_ENV is not production");
  if (built.vars?.PAYMENTS_MODE !== "stripe") problems.push("PAYMENTS_MODE is not stripe");
  if (built.vars?.OPERATOR_EMAIL !== undefined) problems.push("OPERATOR_EMAIL is baked into the build; set it as a secret instead");
  if (built.vars?.CJ_API_KEY !== undefined) problems.push("CJ_API_KEY is baked into the build; set it as a secret instead");
  if (built.vars?.CJ_API_BASE !== undefined) problems.push("CJ_API_BASE is baked into the build; a deployed Worker calls the real CJ API");
  if (built.vars?.TURNSTILE_SECRET_KEY !== undefined) problems.push("TURNSTILE_SECRET_KEY is baked into the build; set it as a secret instead");
  if (built.vars?.TURNSTILE_API_BASE !== undefined) problems.push("TURNSTILE_API_BASE is baked into the build; a deployed Worker calls the real Turnstile service");
  if (built.routes !== undefined || built.route !== undefined) problems.push("the config has routes (AD-03)");
  if (built.workers_dev !== false) problems.push("workers_dev is not off (AD-03)");
  if (built.preview_urls !== false) problems.push("preview_urls is not off (AD-03)");
  return problems;
}
