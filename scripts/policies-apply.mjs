// Fills a brand pack's policy pages from the templates (src/shared/brand/policy-templates.ts).
//
//   npm run policies:apply -- <dir> --email=<support address> [--profiles=<shipping-profiles.json>]
//
// Rewrites <dir>/brand.json in place, keeping every other field. The delivery windows in the shipping policy
// come from the shipping profiles (default fixtures/products/shipping-profiles.json); a real brand passes the
// profiles it actually uses. Read the result before it goes live: the templates are not legal advice.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseBrandConfig } from "../src/shared/brand/schema.ts";
import { renderPolicies } from "../src/shared/brand/policy-templates.ts";

export function applyPolicies(brand, { email, profiles }) {
  return { ...brand, policies: renderPolicies({ brandName: brand.name, supportEmail: email, shippingProfiles: profiles }) };
}

function main(argv) {
  const flags = Object.fromEntries(argv.filter((a) => a.startsWith("--")).map((a) => a.slice(2).split("=")));
  const dir = argv.find((a) => !a.startsWith("--"));
  if (!dir || !flags.email) throw new Error("Usage: npm run policies:apply -- <dir> --email=<support address> [--profiles=<file>]");
  const path = join(resolve(dir), "brand.json");
  const profiles = JSON.parse(readFileSync(resolve(flags.profiles ?? "fixtures/products/shipping-profiles.json"), "utf8"));
  const next = applyPolicies(JSON.parse(readFileSync(path, "utf8")), { email: flags.email, profiles });
  const result = parseBrandConfig(next);
  if (!result.ok) throw new Error(`The brand would no longer validate: ${result.issues.join("; ")}`);
  writeFileSync(path, JSON.stringify(next, null, 2) + "\n");
  console.log(`policies: wrote the five policy pages into ${path}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
