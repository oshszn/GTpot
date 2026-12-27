const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");

test("GTpot localhost loads with healthy API and safe browser diagnostics", async ({ page }) => {
  const diagnostics = {
    consoleErrors:[],
    pageErrors:[],
    failedRequests:[],
    failedApiResponses:[]
  };
  page.on("console", message => {
    if (message.type() === "error") diagnostics.consoleErrors.push(message.text());
  });
  page.on("pageerror", error => diagnostics.pageErrors.push(error.message));
  page.on("requestfailed", request => {
    diagnostics.failedRequests.push({
      url:request.url(),
      failure:request.failure()?.errorText || "unknown"
    });
  });
  page.on("response", response => {
    const expectedDisconnectedMe = response.url().includes("/api/me") && response.status() === 401;
    if (response.url().includes("/api/") && response.status() >= 400 && !expectedDisconnectedMe) {
      diagnostics.failedApiResponses.push({ url:response.url(), status:response.status() });
    }
  });

  const healthResponse = await page.request.get("/api/health");
  expect(healthResponse.status()).toBe(200);
  await page.goto("/", { waitUntil:"domcontentloaded", timeout:30_000 });
  await page.waitForTimeout(750);
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Internal Server Error");
  await expect(page.locator("img").first()).toBeVisible();

  await page.screenshot({
    path:path.join(process.cwd(), "artifacts", "qa", "screenshots", "phase-1-home.png"),
    fullPage:true
  });

  const diagnosticsDir = path.join(process.cwd(), "artifacts", "qa");
  fs.mkdirSync(diagnosticsDir, { recursive:true });
  fs.writeFileSync(
    path.join(diagnosticsDir, "phase-1-browser-diagnostics.json"),
    JSON.stringify(diagnostics, null, 2),
    "utf8"
  );

  expect(diagnostics.pageErrors).toEqual([]);
  expect(diagnostics.failedApiResponses).toEqual([]);
});
