const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./qa/phase4-tests",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [
    ["list"],
    ["html", { outputFolder: "artifacts/qa/phase4-playwright-report", open: "never" }]
  ],
  outputDir: "artifacts/qa/phase4-playwright-results",
  use: {
    baseURL: "http://127.0.0.1:4174",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    ...devices["Desktop Chrome"]
  },
  webServer: {
    command: "node qa/phase4-server.js",
    url: "http://127.0.0.1:4174/api/health",
    reuseExistingServer: false,
    timeout: 60_000
  }
});
