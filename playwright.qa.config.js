const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
  testDir:"./qa/tests",
  timeout:30_000,
  expect:{ timeout:10_000 },
  fullyParallel:false,
  workers:1,
  reporter:[
    ["list"],
    ["html", { outputFolder:"artifacts/qa/playwright-report", open:"never" }]
  ],
  outputDir:"artifacts/qa/test-results",
  use:{
    baseURL:"http://127.0.0.1:4173",
    trace:"retain-on-failure",
    screenshot:"only-on-failure",
    video:"off",
    ...devices["Desktop Chrome"]
  },
  webServer:{
    command:"npm.cmd start",
    url:"http://127.0.0.1:4173/api/health",
    reuseExistingServer:true,
    timeout:30_000
  }
});
