import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLEANUP_CRON } from "./privacy/retention";

type WranglerConfig = {
  name?: string;
  route?: unknown;
  routes?: unknown;
  workers_dev?: boolean;
  preview_urls?: boolean;
  keep_vars?: boolean;
  vars?: Record<string, string>;
  d1_databases?: { binding?: string; database_name?: string }[];
  r2_buckets?: { binding?: string }[];
  workflows?: { binding?: string; class_name?: string }[];
  send_email?: { name?: string }[];
  ai?: { binding?: string };
  triggers?: { crons?: string[] };
  observability?: { enabled?: boolean; head_sampling_rate?: number };
  ratelimits?: { name?: string; namespace_id?: string }[];
  env?: Record<string, WranglerConfig>;
};

function parseJsonc(input: string): unknown {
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
        continue;
      }
      if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
      continue;
    }
    if (char === "/" && next === "/") {
      while (i < input.length && input[i] !== "\n") i += 1;
      i -= 1;
      continue;
    }
    if (char === "/" && next === "*") {
      i += 2;
      while (i < input.length && !(input[i] === "*" && input[i + 1] === "/")) i += 1;
      i += 1;
      continue;
    }
    out += char;
  }
  return JSON.parse(out);
}

describe("wrangler.jsonc", () => {
  const config = parseJsonc(readFileSync("wrangler.jsonc", "utf8")) as WranglerConfig;

  it("keeps domains off the Worker config", () => {
    // AD-03: no routes, and workers.dev and preview URLs stay off.
    expect(config.route).toBeUndefined();
    expect(config.routes).toBeUndefined();
    expect(config.workers_dev).toBe(false);
    expect(config.preview_urls).toBe(false);
    expect(config.keep_vars).toBe(true);
    expect(config.name).toBe("storefront");
  });

  it("defaults to production, so a deploy never allows the ?brand= override", () => {
    // BT-02: only an explicit local opt-in (vite dev, the e2e build, unit tests) changes this.
    expect(config.vars?.APP_ENV).toBe("production");
  });

  it("defaults to real Stripe payments; fake mode is only a local opt-in (CP-04)", () => {
    expect(config.vars?.PAYMENTS_MODE).toBe("stripe");
  });

  it("binds D1, R2, the order workflow, and email", () => {
    expect(config.d1_databases?.map((entry) => entry.binding)).toEqual(["DB"]);
    expect(config.d1_databases?.[0]?.database_name).toBe("storefront");
    expect(config.r2_buckets?.map((entry) => entry.binding)).toEqual(["MEDIA"]);
    expect(config.workflows).toEqual([
      {
        name: "order-workflow",
        binding: "ORDER_WORKFLOW",
        class_name: "OrderWorkflow",
      },
    ]);
    expect(config.send_email).toEqual([{ name: "EMAIL" }]);
  });

  // Slice 7: wrangler does not inherit bindings, so each deployed environment lists its own. Both must stay
  // production-mode, route-free Workers with their own resources (AD-03, CP-04, BT-02).
  describe.each(["preview", "production"])("env.%s", (name) => {
    const env = config.env?.[name];

    it("is a route-free production-mode Worker with real Stripe payments", () => {
      expect(env?.name).toBe(`storefront-${name}`);
      expect(env?.route).toBeUndefined();
      expect(env?.routes).toBeUndefined();
      expect(env?.workers_dev).toBe(false);
      expect(env?.preview_urls).toBe(false);
      expect(env?.keep_vars).toBe(true);
      expect(env?.vars).toEqual({ APP_ENV: "production", PAYMENTS_MODE: "stripe" });
    });

    it("binds its own D1, R2, workflow, email, and lookup limiter", () => {
      expect(env?.d1_databases?.map((d) => [d.binding, d.database_name])).toEqual([["DB", `storefront-${name}`]]);
      expect(env?.r2_buckets).toEqual([{ binding: "MEDIA", bucket_name: `storefront-media-${name}` }]);
      expect(env?.workflows).toEqual([{ name: `order-workflow-${name}`, binding: "ORDER_WORKFLOW", class_name: "OrderWorkflow" }]);
      expect(env?.send_email).toEqual([{ name: "EMAIL" }]);
      expect(env?.ratelimits?.map((r) => r.name)).toEqual(["LOOKUP_LIMITER", "CHECKOUT_LIMITER"]);
    });

    // Slice 8: the optional listing draft. Deployed environments only; a local run has no AI binding.
    it("binds Workers AI for the optional listing draft", () => {
      expect(env?.ai).toEqual({ binding: "AI" });
    });
  });

  // Slice 9: the tracking poll (every 30 minutes). Slice 11: the daily personal data cleanup. Wrangler does not
  // inherit triggers, so each environment repeats them.
  it("runs the tracking poll and the daily cleanup on cron triggers in every environment", () => {
    for (const c of [config, config.env?.preview, config.env?.production]) expect(c?.triggers).toEqual({ crons: ["*/30 * * * *", CLEANUP_CRON] });
  });

  // Slice 11: Workers logs and traces, in every environment.
  it("turns Workers observability on in every environment", () => {
    for (const c of [config, config.env?.preview, config.env?.production]) expect(c?.observability).toEqual({ enabled: true, head_sampling_rate: 1 });
  });

  it("leaves Workers AI out of the local config, where it would need a Cloudflare login", () => {
    expect(config.ai).toBeUndefined();
  });

  it("gives each limiter in each environment its own rate-limit namespace", () => {
    const ids = [config.ratelimits, config.env?.preview?.ratelimits, config.env?.production?.ratelimits].flatMap((r) => r?.map((l) => l.namespace_id) ?? []);
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
  });
});
