import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => {
  // wrangler.jsonc says APP_ENV is "production", and a plain `npm run build` keeps that.
  // The dev server opts in to "development"; the end-to-end run sets APP_ENV explicitly
  // for its local build (playwright.config.ts). BT-02: ?brand= works only outside production.
  const appEnv = process.env.APP_ENV ?? (command === "serve" ? "development" : undefined);
  // CP-04: PAYMENTS_MODE=fake is for local and end-to-end runs only. The dev server opts in; a plain
  // build keeps wrangler.jsonc's "stripe", and the Worker refuses "fake" outside development and test.
  const paymentsMode = process.env.PAYMENTS_MODE ?? (command === "serve" ? "fake" : undefined);
  const vars: Record<string, string> = {};
  if (appEnv) vars.APP_ENV = appEnv;
  if (paymentsMode) vars.PAYMENTS_MODE = paymentsMode;
  // End-to-end runs set the operator's address so the notification email shows up in the outbox.
  if (process.env.OPERATOR_EMAIL) vars.OPERATOR_EMAIL = process.env.OPERATOR_EMAIL;
  // ...and point the CJ adapter at a made-up CJ server (e2e/support/cj-stand-in.mjs). Never set for a deploy.
  if (process.env.CJ_API_KEY) vars.CJ_API_KEY = process.env.CJ_API_KEY;
  if (process.env.CJ_API_BASE) vars.CJ_API_BASE = process.env.CJ_API_BASE;
  return {
    plugins: [react(), cloudflare({ viteEnvironment: { name: "worker" }, config: Object.keys(vars).length > 0 ? { vars } : undefined })],
    build: {
      sourcemap: false,
    },
    environments: {
      client: {
        build: {
          // P-05: the back office is its own page and bundle at /admin/, apart from the storefront's.
          rollupOptions: { input: { main: resolve(import.meta.dirname, "index.html"), admin: resolve(import.meta.dirname, "admin/index.html") } },
        },
      },
      worker: {
        build: {
          sourcemap: false,
        },
      },
    },
  };
});
