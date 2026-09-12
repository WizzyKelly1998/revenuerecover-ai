import { defineConfig, devices } from "@playwright/test";

/**
 * Browser E2E. Boots the app against an isolated PGlite database with simulated providers, so the
 * full journey (signup → verify → business → assistant → missed call → appointment → revenue)
 * runs with no external services.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL: "http://localhost:3100", trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    command: "node scripts/e2e-server.cjs",
    url: "http://localhost:3100/api/health",
    timeout: 180_000,
    reuseExistingServer: false,
  },
});
