import { cloudflareTest } from "@cloudflare/vitest-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, defineProject } from "vitest/config";

// A BuckyDrop sandbox test runs only when its credentials are given in the shell that runs the tests
// (BUCKYDROP_SANDBOX_APP_CODE and BUCKYDROP_SANDBOX_APP_SECRET). Nothing is stored in the repository.
const sandboxBindings: Record<string, string> = {};
if (process.env.BUCKYDROP_SANDBOX_APP_CODE && process.env.BUCKYDROP_SANDBOX_APP_SECRET) {
  sandboxBindings.BUCKYDROP_SANDBOX_APP_CODE = process.env.BUCKYDROP_SANDBOX_APP_CODE;
  sandboxBindings.BUCKYDROP_SANDBOX_APP_SECRET = process.env.BUCKYDROP_SANDBOX_APP_SECRET;
}

export default defineConfig({
  test: {
    projects: [
      defineProject({
        plugins: [react()],
        test: {
          name: "client",
          environment: "jsdom",
          include: ["src/client/**/*.test.tsx"],
          setupFiles: ["src/client/test/setup.ts"],
        },
      }),
      defineProject({
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./wrangler.jsonc" },
            // wrangler.jsonc is production; tests run as "test" so ?brand= can be exercised.
            // The vendor API settings point at stand-in hosts that the tests that need them answer for (AQ-03);
            // no test reaches a real vendor.
            miniflare: {
              bindings: {
                APP_ENV: "test",
                PAYMENTS_MODE: "fake",
                CJ_API_KEY: "demo-cj-key",
                CJ_API_BASE: "http://cj.stand-in.test:12201/api2.0/v1",
                BUCKYDROP_APP_CODE: "demo-app-code",
                BUCKYDROP_APP_SECRET: "demo-app-secret",
                BUCKYDROP_API_BASE: "http://buckydrop.stand-in.test:12202",
                ...sandboxBindings,
              },
            },
          }),
        ],
        test: {
          name: "worker",
          include: ["src/worker/**/*.test.ts"],
          // Workflow tests run whole orders; a slow machine needs more than the 5 s default.
          testTimeout: 30_000,
        },
      }),
      defineProject({
        test: {
          name: "shared",
          environment: "node",
          include: ["src/shared/**/*.test.ts", "src/db/**/*.test.ts", "scripts/**/*.test.ts"],
        },
      }),
    ],
  },
});
