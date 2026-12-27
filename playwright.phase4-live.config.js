require("dotenv").config({ path: require("node:path").join(__dirname, ".env.local") });
const { defineConfig, devices } = require("@playwright/test");

process.env.HOST = "127.0.0.1";
process.env.PORT = "4173";

module.exports = defineConfig({
  testDir: "./qa/phase4-live-tests",
  testMatch: "**/*.spec.js",
  timeout: 60 * 60 * 1000,
  expect: { timeout: 120_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  maxFailures: 1,
  reporter: [
    ["list"],
    ["html", { outputFolder: "artifacts/qa/phase4-live-playwright-report", open: "never" }]
  ],
  outputDir: "artifacts/qa/phase4-live-playwright-results",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    ...devices["Desktop Chrome"]
  },
  webServer: {
    command: "npm.cmd start",
    url: "http://127.0.0.1:4173/api/health",
    reuseExistingServer: false,
    timeout: 60_000
  }
});
