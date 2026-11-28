import { defineConfig, devices } from "@playwright/test";

const previewUrl = "http://127.0.0.1:8787";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: previewUrl,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "mobile",
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 390, height: 844 },
      },
    },
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  webServer: [
    {
      // A made-up CJ API for the vendor-API flow (AQ-03): the Worker below is pointed at it.
      command: "node e2e/support/cj-stand-in.mjs",
      url: "http://127.0.0.1:8790/__health",
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
    command: "npm run db:migrate:local && npm run db:seed:local && npm run build && npm run preview -- --port 8787 --host 127.0.0.1",
    url: previewUrl,
    // The local build opts in to "development" so ?brand= works; production builds do not.
    // OPERATOR_EMAIL makes task notifications land in the development outbox, where the tests read them.
    env: { APP_ENV: "development", PAYMENTS_MODE: "fake", OPERATOR_EMAIL: "operator@example.test", CJ_API_KEY: "e2e-demo-key", CJ_API_BASE: "http://127.0.0.1:8790/api2.0/v1" },
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    },
  ],
});
