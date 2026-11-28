// Performance budgets (Slice 11), checked against the production build in dist/.
//
//   npm run budgets
//
// - The storefront's initial JavaScript (the entry script plus every module the page preloads) is at most
//   250 KB gzipped (P-05, 1 KB = 1000 bytes).
// - The back office is a separate bundle (P-05): the storefront page must not load any of its files, and its
//   own initial JavaScript has a budget of its own.
// - The Worker bundle stays well inside Cloudflare's size limit, so a deploy never fails on size.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

export const BUDGETS = {
  storefrontInitialJsBytes: 250_000,
  adminInitialJsBytes: 450_000,
  workerGzipBytes: 750_000,
};

const gzipSize = (path) => gzipSync(readFileSync(path)).length;

/** Script files a built page loads on first paint: its module scripts and its modulepreload links. */
export function initialScripts(html) {
  const files = new Set();
  for (const tag of html.match(/<(?:script|link)\b[^>]*>/g) ?? []) {
    const isScript = /^<script\b[^>]*\btype="module"/.test(tag);
    const isPreload = /^<link\b[^>]*\brel="modulepreload"/.test(tag);
    if (!isScript && !isPreload) continue;
    const ref = /\b(?:src|href)="([^"]+)"/.exec(tag)?.[1];
    if (ref?.startsWith("/")) files.add(ref.slice(1));
  }
  return [...files];
}

/** Returns { rows, problems }. Each row is { name, bytes, budget }. */
export function checkBudgets(dist = "dist") {
  const rows = [];
  const problems = [];
  const client = join(dist, "client");

  const measure = (name, htmlPath, budget) => {
    if (!existsSync(htmlPath)) {
      problems.push(`${htmlPath} is missing: run the build first`);
      return [];
    }
    const files = initialScripts(readFileSync(htmlPath, "utf8"));
    let bytes = 0;
    for (const file of files) {
      const path = join(client, file);
      if (!existsSync(path)) problems.push(`${htmlPath} refers to ${file}, which the build did not produce`);
      else bytes += gzipSize(path);
    }
    rows.push({ name, bytes, budget });
    if (bytes > budget) problems.push(`${name} is ${(bytes / 1000).toFixed(1)} KB gzipped; the budget is ${(budget / 1000).toFixed(0)} KB`);
    return files;
  };

  const storefront = measure("storefront initial JavaScript", join(client, "index.html"), BUDGETS.storefrontInitialJsBytes);
  const admin = measure("admin initial JavaScript", join(client, "admin", "index.html"), BUDGETS.adminInitialJsBytes);

  const leaked = storefront.filter((file) => admin.includes(file) && /admin/i.test(file));
  if (leaked.length > 0) problems.push(`the storefront page loads back-office files: ${leaked.join(", ")}`);

  const worker = join(dist, "worker", "index.js");
  if (existsSync(worker)) {
    const bytes = gzipSize(worker);
    rows.push({ name: "worker bundle", bytes, budget: BUDGETS.workerGzipBytes });
    if (bytes > BUDGETS.workerGzipBytes) problems.push(`the Worker bundle is ${(bytes / 1000).toFixed(1)} KB gzipped; the budget is ${(BUDGETS.workerGzipBytes / 1000).toFixed(0)} KB`);
  } else {
    problems.push(`${worker} is missing: run the build first`);
  }
  return { rows, problems };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { rows, problems } = checkBudgets(process.argv[2] ?? "dist");
  for (const row of rows) console.log(`budgets: ${row.name.padEnd(32)} ${(row.bytes / 1000).toFixed(1).padStart(7)} KB of ${(row.budget / 1000).toFixed(0)} KB`);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`budgets: FAIL ${problem}`);
    process.exit(1);
  }
  console.log("budgets: ok");
}
