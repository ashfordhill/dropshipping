import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// `npm run simulate` runs scenarios through the real workflow inside workerd. This config is only for that
// script; `npm run test:unit` does not use it.
export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: { bindings: { APP_ENV: "test", PAYMENTS_MODE: "fake" } },
    }),
  ],
  test: {
    name: "simulate",
    include: ["src/worker/simulator/*.sim.ts"],
    testTimeout: 60_000,
    reporters: ["dot"],
  },
});
