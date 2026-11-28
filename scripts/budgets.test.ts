import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script
import { BUDGETS, checkBudgets, initialScripts } from "./budgets.mjs";

// Slice 11: the performance budget check, against small made-up builds.

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

function build({ storefrontBytes = 1000, storefrontHtml, adminBytes = 1000 }: { storefrontBytes?: number; storefrontHtml?: string; adminBytes?: number } = {}) {
  const dist = mkdtempSync(join(tmpdir(), "budget-"));
  dirs.push(dist);
  mkdirSync(join(dist, "client", "assets"), { recursive: true });
  mkdirSync(join(dist, "client", "admin"), { recursive: true });
  mkdirSync(join(dist, "worker"), { recursive: true });
  // Random bytes do not compress, so the gzip size is about the raw size.
  writeFileSync(join(dist, "client", "assets", "main-a.js"), randomBytes(storefrontBytes));
  writeFileSync(join(dist, "client", "assets", "admin-a.js"), randomBytes(adminBytes));
  writeFileSync(join(dist, "client", "index.html"), storefrontHtml ?? `<html><head><script type="module" crossorigin src="/assets/main-a.js"></script></head></html>`);
  writeFileSync(join(dist, "client", "admin", "index.html"), `<html><head><script type="module" src="/assets/admin-a.js"></script></head></html>`);
  writeFileSync(join(dist, "worker", "index.js"), "export default {}");
  return dist;
}

describe("performance budgets", () => {
  it("reads the entry script and the preloaded modules, and nothing else", () => {
    const html = `<link rel="icon" href="/favicon.svg"><script type="module" crossorigin src="/assets/main-x.js"></script><link rel="modulepreload" crossorigin href="/assets/shared-y.js"><link rel="stylesheet" href="/assets/a.css">`;
    expect(initialScripts(html)).toEqual(["assets/main-x.js", "assets/shared-y.js"]);
  });

  it("passes a small build", () => {
    const { problems, rows } = checkBudgets(build());
    expect(problems).toEqual([]);
    expect(rows.map((r: { name: string }) => r.name)).toEqual(["storefront initial JavaScript", "admin initial JavaScript", "worker bundle"]);
  });

  it("fails a storefront over 250 KB gzipped (P-05)", () => {
    expect(BUDGETS.storefrontInitialJsBytes).toBe(250_000);
    const { problems } = checkBudgets(build({ storefrontBytes: 260_000 }));
    expect(problems.join()).toMatch(/storefront initial JavaScript is 26\d\.\d KB gzipped; the budget is 250 KB/);
  });

  it("fails when the storefront page loads a back-office file", () => {
    const html = `<script type="module" src="/assets/main-a.js"></script><script type="module" src="/assets/admin-a.js"></script>`;
    expect(checkBudgets(build({ storefrontHtml: html })).problems.join()).toContain("loads back-office files");
  });

  it("fails when there is no build", () => {
    expect(checkBudgets(join(tmpdir(), "no-such-dist")).problems.length).toBeGreaterThan(0);
  });
});
