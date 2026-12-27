const { test, expect } = require("@playwright/test");
const qaWallets = require("../gtpot-qa-wallets.json");

async function installControlledWallet(page, address) {
  await page.addInitScript(walletAddress => {
    const module = {
      productId:"varial",
      productName:"Controlled QA wallet",
      productIcon:"",
      isAvailable:async () => true,
      getAddress:async () => ({ address:walletAddress })
    };
    const wallet = {
      selectedModule:module,
      setNetwork() {},
      setWallet() { this.selectedModule = module; },
      getNetwork:async () => ({ networkPassphrase:"Test SDF Network ; September 2015" }),
      fetchAddress:async () => ({ address:walletAddress }),
      signTransaction:async xdr => {
        if (window.__gtpotRejectSigning) throw new Error("User rejected transaction");
        return { signedTxXdr:xdr, signerAddress:walletAddress };
      },
      disconnect:async function() { this.selectedModule = null; }
    };
    window.GTPotWalletKit = { init:() => ({ modules:[module], StellarWalletsKit:wallet }) };
  }, address);
  await page.route("**/wallet-kit.bundle.js", route => route.fulfill({ status:200, body:"" }));
}

test("homepage uses requested hero copy and XLM-only product copy", async ({ page }) => {
  await page.goto("/", { waitUntil:"domcontentloaded" });
  await expect(page.getByRole("heading", { name:"one better way to save together." })).toBeVisible();
  await expect(page.locator(".hero-desc")).toHaveText("Group savings made simple with GTpot powered by Stellar");
  await expect(page.getByText("pot in. pay out.", { exact:true }).last()).toBeVisible();
  await expect(page.getByText("XLM/USDC ON STELLAR", { exact:true })).toHaveCount(0);
  await expect(page.getByText("TESTNET MVP ASSET", { exact:true })).toBeVisible();
  await expect(page.locator("#heroPotId, #heroJoin")).toHaveCount(0);
  await expect(page.locator(".hero-actions").getByRole("link", { name:"Create Pot" })).toHaveAttribute("href", "/pots/create");
  await expect(page.locator(".hero-actions").getByRole("link", { name:"Join Pot" })).toHaveAttribute("href", "/pots/join");
  await expect(page.locator(".cta-actions").getByRole("link", { name:"Join Pot" })).toHaveAttribute("href", "/pots/join");
});

test("Learn page uses the requested heading and keeps its existing introduction", async ({ page }) => {
  await page.goto("/learn", { waitUntil:"domcontentloaded" });
  await expect(page.getByRole("heading", { name:"Learn." })).toBeVisible();
  await expect(page.locator(".page-heading p")).toHaveText("Understand group savings, contributions and Stellar Testnet.");
  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height:900 });
    const dimensions = await page.evaluate(() => ({
      pageWidth:document.documentElement.scrollWidth,
      viewportWidth:document.documentElement.clientWidth
    }));
    expect(dimensions.pageWidth).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
  }
});

test("homepage setup command copies the full text before, during and after typing", async ({ page, context }) => {
  const command = "Read grouptrustpot.xyz/pot.md and set me up with GTpot";
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  await page.goto("/", { waitUntil:"domcontentloaded" });
  const output = page.locator("[data-command-output]");
  const copyButton = page.getByRole("button", { name:"Copy setup command" });
  await expect(copyButton).toBeVisible();
  await expect(output).toHaveText("");

  await copyButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#toast")).toHaveText("Copied");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(command);

  await page.clock.runFor(700);
  const partialText = await output.textContent();
  expect(partialText.length).toBeGreaterThan(0);
  expect(partialText.length).toBeLessThan(command.length);
  await copyButton.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(command);

  await page.clock.runFor(3000);
  await expect(output).toHaveText(command);
  const cursor = await output.evaluate(element => ({
    color:getComputedStyle(element, "::after").backgroundColor,
    animation:getComputedStyle(element, "::after").animationName
  }));
  expect(cursor.color).toBe("rgb(49, 92, 255)");
  expect(cursor.animation).toBe("command-cursor-blink");
  await copyButton.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(command);

  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height:900 });
    const dimensions = await page.evaluate(() => ({
      pageWidth:document.documentElement.scrollWidth,
      viewportWidth:document.documentElement.clientWidth,
      commandWidth:document.querySelector(".join-command").getBoundingClientRect().width
    }));
    expect(dimensions.pageWidth).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
    expect(dimensions.commandWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  }

  await page.locator(".hero-actions").getByRole("link", { name:"Join Pot" }).click();
  await expect(page).toHaveURL(/\/pots\/join$/);
  await expect(page.locator("#joinId")).toBeVisible();
});

test("homepage setup command is static when reduced motion is preferred", async ({ page }) => {
  await page.emulateMedia({ reducedMotion:"reduce" });
  await page.goto("/", { waitUntil:"domcontentloaded" });
  await expect(page.locator("[data-command-output]")).toHaveText("Read grouptrustpot.xyz/pot.md and set me up with GTpot");
  const animation = await page.locator(".command-output").evaluate(element =>
    getComputedStyle(element, "::after").animationName
  );
  expect(animation).toBe("none");
});

test("create Pot summary formats fixed XLM payouts without floating-point artifacts", async ({ page }) => {
  await page.goto("/pots/create", { waitUntil:"domcontentloaded" });
  await page.fill("#potName", "QA precision");
  await page.fill("#amount", "1.1");
  await page.selectOption("#members", "3");
  await expect(page.locator("#contributionFrequency option")).toHaveCount(5);
  await page.selectOption("#contributionFrequency", "14d");
  await expect(page.locator("#summaryAmount")).toHaveText("1.1 XLM");
  await expect(page.locator("#summaryPayout")).toHaveText("3.3 XLM");
  await expect(page.locator("#summaryFrequency")).toHaveText("Every 14 days");
});

test("Pot creation persists the selected application schedule before contract signing", async ({ page }) => {
  const creator = qaWallets.wallets.CREATOR.publicKey;
  let createBody = null;
  await installControlledWallet(page, creator);
  await page.route("**/api/me", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ authenticated:true, address:creator })
  }));
  await page.route("**/api/transactions?*", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ transactions:[] })
  }));
  await page.route("**/api/pots", async route => {
    createBody = route.request().postDataJSON();
    await route.fulfill({
      status:201,
      contentType:"application/json",
      body:JSON.stringify({
        pot:{
          potId:"POT-A0000007",
          name:"Schedule persistence",
          fixedContribution:"10000000",
          contributionFrequency:createBody.contributionFrequency
        }
      })
    });
  });
  await page.route("**/api/contracts/prepare", route => route.fulfill({
    status:503,
    contentType:"application/json",
    body:JSON.stringify({ error:"Controlled test stops before signing." })
  }));
  await page.goto("/pots/create");
  await page.fill("#potName", "Schedule persistence");
  await page.fill("#amount", "1");
  await page.selectOption("#members", "3");
  await page.selectOption("#contributionFrequency", "21d");
  await page.getByRole("button", { name:"Review & Create" }).click();
  await expect.poll(() => createBody?.contributionFrequency).toBe("21d");
  await expect(page.locator("#toast")).toContainText("Controlled test stops before signing.");
});

test("Pot cards show membership and confirmed round funding from live contract state", async ({ page }) => {
  const address = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
  await page.route("**/api/me", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ authenticated:true, address })
  }));
  const makeState = (activeCount, contributionCount) => ({
    pot_id:`POT-A000000${activeCount}`,
    lifecycle:{ name:"Collecting" },
    active_count:activeCount,
    target_count:3,
    fixed_contribution:"10000001",
    contribution_count:contributionCount
  });
  await page.route("**/api/pots", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ pots:[
      { potId:"POT-A0000001", name:"Partial progress", onChain:true, contributionFrequency:"7d", onChainState:makeState(2, 1) },
      { potId:"POT-A0000002", name:"Full progress", onChain:true, onChainState:makeState(3, 3) },
      { potId:"POT-A0000003", name:"Unrefreshed state", onChain:true, targetCount:3, members:[address] }
    ] })
  }));
  await page.goto("/pots", { waitUntil:"domcontentloaded" });
  const partial = page.locator(".pot-card").filter({ hasText:"Partial progress" });
  await expect(partial.getByText("2 of 3 joined")).toBeVisible();
  await expect(partial.getByText("Every 7 days")).toBeVisible();
  await expect(partial.getByText("1.0000001 XLM of 3.0000003 XLM")).toBeVisible();
  await expect(partial.getByText("2.0000002 XLM remaining")).toBeVisible();
  const complete = page.locator(".pot-card").filter({ hasText:"Full progress" });
  await expect(complete.getByText("3 of 3 joined")).toBeVisible();
  await expect(complete.getByText("3.0000003 XLM of 3.0000003 XLM")).toBeVisible();
  const unrefreshed = page.locator(".pot-card").filter({ hasText:"Unrefreshed state" });
  await expect(unrefreshed.getByText("Membership progress unavailable")).toBeVisible();
  await expect(unrefreshed.getByText("Funding progress unavailable")).toBeVisible();
  await expect(unrefreshed.getByText("Schedule", { exact:true })).toHaveCount(0);
});

test("legacy Pot details omit unset schedule information", async ({ page }) => {
  const member = qaWallets.wallets.MEMBER_2.publicKey;
  const creator = qaWallets.wallets.CREATOR.publicKey;
  const potId = "POT-A0000011";
  await installControlledWallet(page, member);
  await page.route("**/api/me", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ authenticated:true, address:member })
  }));
  await page.route(`**/api/pots/${potId}`, route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({
      pot:{ potId, name:"Legacy schedule metadata" },
      onChain:{
        pot_id:potId,
        creator,
        curator:creator,
        members:[creator],
        active_count:1,
        target_count:3,
        fixed_contribution:"10000000",
        contribution_count:1,
        round:1,
        held:"0",
        round_funded:false,
        lifecycle:{ name:"Collecting" }
      },
      status:"Observed contract state",
      potActivityState:{ available:true, invitations:[], exitRequests:[] },
      recentActivity:[]
    })
  }));
  await page.route("**/api/transactions?*", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ transactions:[] })
  }));
  await page.goto(`/pots/${potId}`);
  await expect(page.getByRole("heading", { name:"Legacy schedule metadata" })).toBeVisible();
  await expect(page.locator(".pot-schedule")).toHaveCount(0);
  await expect(page.getByText("Observed contract state", { exact:true })).toHaveCount(0);
  await expect(page.getByText("Members", { exact:true })).toBeVisible();
  await expect(page.getByText("1 of 3 joined")).toBeVisible();
  await expect(page.getByRole("progressbar", { name:"Members" })).toHaveAttribute("aria-valuenow", "1");
  await expect(page.getByRole("progressbar", { name:"Funding round" })).toHaveAttribute("aria-valuenow", "33.33");
  await expect(page.getByText("1 XLM of 3 XLM")).toBeVisible();
  await expect(page.getByText("2 XLM remaining")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Schedule not set");
  await expect(page.locator("main")).not.toContainText("Next cycle target date");

  const payoutOrderHint = page.getByRole("button", { name:"More information about members and payout order" });
  const payoutOrderCopy = "The creator gets paid first, then members in the order they joined. The smart contract sets each recipient and payout amount.";
  await expect(page.getByText(payoutOrderCopy, { exact:true })).toBeHidden();
  await payoutOrderHint.focus();
  await page.keyboard.press("Enter");
  await expect(payoutOrderHint).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText(payoutOrderCopy, { exact:true })).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.getByText(payoutOrderCopy, { exact:true })).toBeHidden();
  await payoutOrderHint.click();
  await page.getByRole("heading", { name:"Legacy schedule metadata" }).click();
  await expect(payoutOrderHint).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText(payoutOrderCopy, { exact:true })).toBeHidden();

  const fundingHint = page.getByRole("button", { name:"More information about funding progress" });
  await fundingHint.click();
  await expect(page.getByText("Progress reflects contributions confirmed by the contract for the current round.", { exact:true })).toBeVisible();
  await page.getByRole("heading", { name:"Legacy schedule metadata" }).click();
  await expect(page.locator("#fundingRoundInfo")).toBeHidden();

  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height:900 });
    const dimensions = await page.evaluate(() => ({
      pageWidth:document.documentElement.scrollWidth,
      viewportWidth:document.documentElement.clientWidth
    }));
    expect(dimensions.pageWidth).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
  }
});

test("eligible member reviews fixed contribution before signing and sees confirmed progress", async ({ page }) => {
  const member = qaWallets.wallets.MEMBER_2.publicKey;
  const potId = "POT-A0000004";
  let contributed = false;
  let prepareCount = 0;
  await installControlledWallet(page, member);
  await page.route("**/api/me", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ authenticated:true, address:member })
  }));
  await page.route(`**/api/pots/${potId}`, route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({
      pot:{ potId, name:"Contribution journey", targetCount:3, fixedContribution:"10000001", contributionFrequency:"7d" },
      onChain:{
        pot_id:potId,
        name:"Contribution journey",
        creator:qaWallets.wallets.CREATOR.publicKey,
        curator:qaWallets.wallets.CURATOR.publicKey,
        members:[qaWallets.wallets.CREATOR.publicKey, member, qaWallets.wallets.MEMBER_3.publicKey],
        active_count:3,
        target_count:3,
        fixed_contribution:"10000001",
        contribution_count:contributed ? 1 : 0,
        round:1,
        lifecycle:{ name:"Collecting" },
        round_funded:false,
        payout_done_count:0,
        election_open:false,
        failure_review_open:false
      },
      memberContributionStatus:contributed,
      potActivityState:{ available:true, invitations:[], exitRequests:[] },
      recentActivity:[]
    })
  }));
  await page.route("**/api/transactions?*", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ transactions:[] })
  }));
  await page.route("**/api/contracts/prepare", async route => {
    prepareCount++;
    const body = route.request().postDataJSON();
    expect(body).toMatchObject({ method:"contribute", source:member });
    expect(body.args.slice(0, 3)).toEqual([potId, member, "10000001"]);
    expect(body.args).toHaveLength(4);
    await route.fulfill({
      status:200,
      contentType:"application/json",
      body:JSON.stringify({
        id:"contribution-test",
        xdr:"controlled-contribution-xdr",
        networkPassphrase:"Test SDF Network ; September 2015"
      })
    });
  });
  await page.route("**/api/contracts/submit", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ id:"contribution-test", status:"SUBMITTED", hash:"ef".repeat(32) })
  }));
  await page.route("**/api/contracts/transactions/contribution-test", async route => {
    contributed = true;
    await route.fulfill({
      status:200,
      contentType:"application/json",
      body:JSON.stringify({ id:"contribution-test", status:"SUCCESS", potStateVerified:true })
    });
  });

  await page.goto(`/pots/${potId}`);
  await expect(page.getByText("Your fixed contribution is due for Round 1.")).toBeVisible();
  await page.getByRole("button", { name:"Contribute" }).click();
  await expect(page.locator("#contributionReview")).toBeVisible();
  await expect(page.locator("#contributionReview")).toContainText("1.0000001 XLM");
  expect(prepareCount).toBe(0);
  await page.getByRole("button", { name:"Confirm & sign" }).click();
  await expect(page.getByText("Your contribution for Round 1 is confirmed.")).toBeVisible({ timeout:15_000 });
  expect(prepareCount).toBe(1);
  await expect(page.getByRole("progressbar", { name:"Funding round" })).toHaveAttribute("aria-valuenow", "33.33");
  await expect(page.locator('[data-pot-action="contribute"]')).toHaveCount(0);
  await page.setViewportSize({ width:390, height:844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  const menuSummary = page.locator(".pot-overflow summary");
  await menuSummary.click();
  await expect(page.getByRole("menuitem", { name:"Curator election" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name:"Curator election" })).toBeHidden();
  await menuSummary.click();
  await page.getByRole("menuitem", { name:"Curator election" }).click();
  await expect(page.locator('[data-secondary-panel="curator"]')).toBeVisible();
});

test("ineligible or already-contributed wallets do not get an active contribution action", async ({ page }) => {
  const member = qaWallets.wallets.MEMBER_2.publicKey;
  const potId = "POT-A0000005";
  let contributionStatus = true;
  let members = [qaWallets.wallets.CREATOR.publicKey, member];
  await installControlledWallet(page, member);
  await page.route("**/api/me", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ authenticated:true, address:member })
  }));
  await page.route(`**/api/pots/${potId}`, route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({
      pot:{ potId, name:"Contribution permissions", targetCount:3, fixedContribution:"10000000" },
      onChain:{
        pot_id:potId,
        creator:qaWallets.wallets.CREATOR.publicKey,
        curator:qaWallets.wallets.CURATOR.publicKey,
        members,
        active_count:2,
        target_count:3,
        fixed_contribution:"10000000",
        contribution_count:1,
        round:1,
        lifecycle:{ name:"Collecting" },
        round_funded:false,
        payout_done_count:0,
        election_open:false,
        failure_review_open:false
      },
      memberContributionStatus:contributionStatus,
      potActivityState:{ available:true, invitations:[], exitRequests:[] }
    })
  }));
  await page.route("**/api/transactions?*", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ transactions:[] })
  }));
  await page.goto(`/pots/${potId}`);
  await expect(page.getByText("Your contribution for Round 1 is confirmed.")).toBeVisible();
  await expect(page.locator('[data-pot-action="contribute"]')).toHaveCount(0);
  contributionStatus = false;
  members = [qaWallets.wallets.CREATOR.publicKey];
  await page.reload();
  await expect(page.locator('[data-pot-action="contribute"]')).toHaveCount(0);
  await expect(page.getByText("No actions are currently available to this wallet.")).toBeVisible();
});

test("wallet rejection restores the contribution action without changing confirmed progress", async ({ page }) => {
  const member = qaWallets.wallets.MEMBER_2.publicKey;
  const potId = "POT-A0000006";
  let submitCount = 0;
  await installControlledWallet(page, member);
  await page.addInitScript(() => { window.__gtpotRejectSigning = true; });
  await page.route("**/api/me", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ authenticated:true, address:member })
  }));
  await page.route(`**/api/pots/${potId}`, route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({
      pot:{ potId, name:"Rejected contribution", targetCount:3, fixedContribution:"10000000" },
      onChain:{
        pot_id:potId,
        creator:qaWallets.wallets.CREATOR.publicKey,
        curator:qaWallets.wallets.CURATOR.publicKey,
        members:[qaWallets.wallets.CREATOR.publicKey, member],
        active_count:2,
        target_count:3,
        fixed_contribution:"10000000",
        contribution_count:0,
        round:1,
        lifecycle:{ name:"Collecting" },
        round_funded:false,
        payout_done_count:0,
        election_open:false,
        failure_review_open:false
      },
      memberContributionStatus:false,
      potActivityState:{ available:true, invitations:[], exitRequests:[] }
    })
  }));
  await page.route("**/api/transactions?*", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ transactions:[] })
  }));
  await page.route("**/api/contracts/prepare", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({
      id:"rejected-contribution",
      xdr:"controlled-contribution-xdr",
      networkPassphrase:"Test SDF Network ; September 2015"
    })
  }));
  await page.route("**/api/contracts/submit", async route => {
    submitCount++;
    await route.fulfill({ status:500, contentType:"application/json", body:"{}" });
  });
  await page.goto(`/pots/${potId}`);
  await page.getByRole("button", { name:"Contribute" }).click();
  await page.getByRole("button", { name:"Confirm & sign" }).click();
  await expect(page.locator("#toast")).toContainText("User rejected transaction");
  await expect(page.locator('[data-pot-action="contribute"]')).toBeEnabled();
  await expect(page.getByRole("button", { name:"Confirm & sign" })).toBeEnabled();
  await expect(page.getByRole("progressbar", { name:"Funding round" })).toHaveAttribute("aria-valuenow", "0");
  expect(submitCount).toBe(0);
});

test("join Pot rejects malformed canonical Pot IDs before transaction preparation", async ({ page }) => {
  await page.goto("/pots/join", { waitUntil:"domcontentloaded" });
  await page.fill("#joinId", "invalid-pot");
  await page.check("#termsAcceptance");
  await page.check("#riskAcceptance");
  await page.click("#joinForm button[type='submit']");
  await expect(page.locator("#toast")).toContainText("valid Pot ID");
});

test("wallet dialog exposes Varial and alternative wallet options", async ({ page }) => {
  await page.goto("/", { waitUntil:"domcontentloaded" });
  await page.click('[data-action="connect"]');
  await expect(page.locator("#walletModal")).not.toHaveAttribute("hidden", "");
  await expect(page.getByText("Varial (formerly Freighter)", { exact:true })).toBeVisible();
});

test("main application routes render and unknown routes show a real not-found page", async ({ page }) => {
  for (const route of ["/", "/pots", "/pots/create", "/pots/join", "/learn", "/terms", "/privacy", "/risk-disclosure", "/cookies"]) {
    const response = await page.goto(route, { waitUntil:"domcontentloaded" });
    expect(response?.status()).toBe(200);
    await expect(page.locator("#app")).toBeVisible();
  }
  await page.goto("/definitely-not-a-route", { waitUntil:"domcontentloaded" });
  await expect(page.getByRole("heading", { name:"Page not found" })).toBeVisible();
});

test("My Pots filters confirmed active, completed and unconfirmed records", async ({ page }) => {
  await page.route("**/api/me", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ authenticated:true, address:"GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF" })
  }));
  await page.route("**/api/pots", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({
      pots:[
        { potId:"POT-A0000001", name:"Active QA Pot", status:"Awaiting members", targetCount:3, fixedContribution:"10000000", members:[ "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF" ], onChain:true },
        { potId:"POT-A0000002", name:"Completed QA Pot", status:"Completed", targetCount:3, fixedContribution:"10000000", members:[ "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF" ], onChain:true },
        { potId:"POT-A3492E8A", name:"Unconfirmed QA Pot", status:"Creation pending", targetCount:3, fixedContribution:"10000000", members:[ "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF" ], onChain:false }
      ]
    })
  }));
  await page.goto("/pots", { waitUntil:"domcontentloaded" });
  await expect(page.getByText("Active QA Pot", { exact:true })).toBeVisible();
  await expect(page.getByText("Completed QA Pot", { exact:true })).toBeVisible();
  await page.click('[data-pot-filter="active"]');
  await expect(page.getByText("Active QA Pot", { exact:true })).toBeVisible();
  await expect(page.getByText("Completed QA Pot", { exact:true })).toBeHidden();
  await expect(page.getByText("Unconfirmed QA Pot", { exact:true })).toBeHidden();
  await page.click('[data-pot-filter="completed"]');
  await expect(page.getByText("Completed QA Pot", { exact:true })).toBeVisible();
  await expect(page.getByText("Active QA Pot", { exact:true })).toBeHidden();
  await page.click('[data-pot-filter="all"]');
  await expect(page.getByText("Unconfirmed QA Pot", { exact:true })).toBeVisible();
});

test("desktop and mobile layouts do not create horizontal overflow", async ({ page }) => {
  for (const viewport of [{ width:1280, height:800 }, { width:390, height:844 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/", { waitUntil:"domcontentloaded" });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  }
});

test("invitation link survives logout and authenticates the intended alternate QA wallet", async ({ page }) => {
  const creator = qaWallets.wallets.CREATOR.publicKey;
  const invitee = qaWallets.wallets.MEMBER_2.publicKey;
  let authenticatedAddress = null;
  let preparedJoin = null;
  let contractSubmissionCount = 0;

  await page.addInitScript(({ creatorAddress }) => {
    window.__gtpotSelectedAddress = creatorAddress;
    window.__gtpotSignedAddresses = [];
    const module = {
      productId:"varial",
      productName:"Controlled QA wallet",
      productIcon:"",
      isAvailable:async () => true,
      getAddress:async () => ({ address:window.__gtpotSelectedAddress })
    };
    const walletKit = {
      selectedModule:null,
      setNetwork() {},
      setWallet() { this.selectedModule = module; },
      getNetwork:async () => ({ networkPassphrase:"Test SDF Network ; September 2015" }),
      fetchAddress:async () => ({ address:window.__gtpotSelectedAddress }),
      signTransaction:async (xdr, options) => {
        window.__gtpotSignedAddresses.push(options.address);
        if (xdr === "prepared-contract-xdr") throw new Error("User rejected transaction");
        return { signedTxXdr:xdr, signerAddress:options.address };
      },
      disconnect:async function() { this.selectedModule = null; }
    };
    window.GTPotWalletKit = { init:() => ({ modules:[module], StellarWalletsKit:walletKit }) };
  }, { creatorAddress:creator });

  await page.route("**/wallet-kit.bundle.js", route => route.fulfill({ status:200, body:"" }));
  await page.route("**/api/me", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify(authenticatedAddress
      ? { authenticated:true, address:authenticatedAddress }
      : { authenticated:false })
  }));
  await page.route("**/api/auth/challenge", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({
      transaction:"controlled-auth-challenge",
      networkPassphrase:"Test SDF Network ; September 2015"
    })
  }));
  await page.route("**/api/auth/verify", async route => {
    const body = route.request().postDataJSON();
    authenticatedAddress = body.address;
    await route.fulfill({
      status:200,
      contentType:"application/json",
      body:JSON.stringify({ address:authenticatedAddress })
    });
  });
  await page.route("**/api/auth/logout", async route => {
    authenticatedAddress = null;
    await route.fulfill({ status:200, contentType:"application/json", body:"{}" });
  });
  await page.route("**/api/pots/POT-A0000001/preview", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({
      pot:{ potId:"POT-A0000001", name:"Invitation QA", targetCount:3, fixedContribution:"10000000" },
      onChain:{
        pot_id:"POT-A0000001",
        name:"Invitation QA",
        lifecycle:{ name:"AwaitingMembers" },
        active_count:1,
        target_count:3,
        fixed_contribution:"10000000"
      }
    })
  }));
  await page.route("**/api/legal/accept", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:"{}"
  }));
  await page.route("**/api/contracts/prepare", async route => {
    preparedJoin = route.request().postDataJSON();
    await route.fulfill({
      status:200,
      contentType:"application/json",
      body:JSON.stringify({
        id:"controlled-join",
        xdr:"prepared-contract-xdr",
        networkPassphrase:"Test SDF Network ; September 2015"
      })
    });
  });
  await page.route("**/api/contracts/submit", async route => {
    contractSubmissionCount++;
    await route.fulfill({ status:500, contentType:"application/json", body:"{}" });
  });

  await page.goto(`/pots/join?potId=POT-A0000001&invitee=${encodeURIComponent(invitee)}`);
  await expect(page.getByText("Invitation wallet:", { exact:false })).toContainText(invitee);
  await page.click('[data-action="connect"]');
  await page.click('[data-wallet="varial"]');
  await expect(page.getByRole("button", { name:"Switch wallet" })).toBeHidden();
  await expect.poll(() => authenticatedAddress).toBe(creator);

  await page.locator('button[data-action="profile"]').first().click();
  await page.getByRole("button", { name:"Switch wallet" }).click();
  await expect(page.locator("#walletModal")).not.toHaveAttribute("hidden", "");
  await page.evaluate(address => { window.__gtpotSelectedAddress = address; }, invitee);
  await page.click('[data-wallet="varial"]');
  await expect.poll(() => authenticatedAddress).toBe(invitee);
  await expect(page.locator("#joinId")).toHaveValue(/invitee=/);

  await page.check("#termsAcceptance");
  await page.check("#riskAcceptance");
  await page.click("#joinForm button[type='submit']");
  await expect(page.locator("#toast")).toContainText("User rejected transaction");
  expect(preparedJoin).toMatchObject({
    method:"join_pot",
    source:invitee,
    args:["POT-A0000001", invitee]
  });
  expect(await page.evaluate(() => window.__gtpotSignedAddresses)).toContain(invitee);
  expect(contractSubmissionCount).toBe(0);
  await expect(page.getByRole("button", { name:"Join Pot" })).toBeEnabled();
});

test("confirmed invitation, revocation and replacement update dashboard actions", async ({ page }) => {
  const creator = qaWallets.wallets.CREATOR.publicKey;
  const invitee = qaWallets.wallets.MEMBER_2.publicKey;
  const potId = "POT-A0000001";
  const activity = { invitations:[], exitRequests:[] };
  const calls = new Map();
  let prepareCount = 0;
  let transactionSequence = 0;
  let releaseFirstPreparation;
  const firstPreparationGate = new Promise(resolve => { releaseFirstPreparation = resolve; });

  await installControlledWallet(page, creator);
  await page.route("**/api/me", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ authenticated:true, address:creator })
  }));
  await page.route(`**/api/pots/${potId}`, route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({
      pot:{ potId, name:"Invitation dashboard", targetCount:3, fixedContribution:"10000000" },
      onChain:{
        pot_id:potId,
        name:"Invitation dashboard",
        creator,
        curator:creator,
        members:[creator],
        active_count:1,
        target_count:3,
        fixed_contribution:"10000000",
        lifecycle:{ name:"AwaitingMembers" },
        election_open:false,
        failure_review_open:false,
        round:0,
        payout_done_count:0
      },
      potActivityState:{ available:true, source:"confirmed_application_transactions", ...activity }
    })
  }));
  await page.route("**/api/transactions?*", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ transactions:[] })
  }));
  await page.route("**/api/contracts/prepare", async route => {
    const body = route.request().postDataJSON();
    const id = `invite-tx-${++transactionSequence}`;
    calls.set(id, body);
    prepareCount++;
    if (prepareCount === 1) await firstPreparationGate;
    await route.fulfill({
      status:200,
      contentType:"application/json",
      body:JSON.stringify({
        id,
        xdr:`controlled-${id}`,
        networkPassphrase:"Test SDF Network ; September 2015"
      })
    });
  });
  await page.route("**/api/contracts/submit", async route => {
    const body = route.request().postDataJSON();
    await route.fulfill({
      status:200,
      contentType:"application/json",
      body:JSON.stringify({ id:body.id, status:"Submitted", hash:"ab".repeat(32) })
    });
  });
  await page.route("**/api/contracts/transactions/*", async route => {
    const id = route.request().url().split("/").pop();
    const call = calls.get(id);
    const [idArg, , inviteeArg] = call.args;
    const existing = activity.invitations.find(item => item.address === inviteeArg);
    if (call.method === "invite_member") {
      if (existing) existing.status = "Invited";
      else activity.invitations.push({ address:inviteeArg, status:"Invited" });
    } else if (call.method === "revoke_invitation" && existing) {
      existing.status = "Revoked";
    }
    await route.fulfill({
      status:200,
      contentType:"application/json",
      body:JSON.stringify({ id, status:"SUCCESS", hash:"ab".repeat(32), potStateVerified:true })
    });
  });

  await page.goto(`/pots/${potId}`);
  await page.locator(".pot-overflow summary").click();
  await page.getByRole("menuitem", { name:"Manage invitations and membership" }).click();
  const inviteButton = page.locator("[data-new-invitation]");
  await expect(inviteButton).toBeDisabled();
  await page.locator('[data-pot-input="invitee"]').fill(invitee);
  await expect(inviteButton).toBeEnabled();
  await inviteButton.click();
  await expect.poll(() => prepareCount).toBe(1);
  await expect(inviteButton).toBeDisabled();
  await page.evaluate(() => document.querySelector("[data-new-invitation]")
    .dispatchEvent(new MouseEvent("click", { bubbles:true })));
  await expect.poll(() => prepareCount).toBe(1);
  releaseFirstPreparation();
  await expect(page.getByText(invitee, { exact:true })).toBeVisible();
  await expect(page.locator("li").filter({ hasText:invitee })).toContainText("Invited");
  await expect(inviteButton).toBeDisabled();
  await expect(page.getByRole("button", { name:"Revoke" })).toBeVisible();
  await expect(page.getByRole("button", { name:"Copy invitation link" })).toBeVisible();

  await page.getByRole("button", { name:"Revoke" }).click();
  await expect(page.getByRole("button", { name:"Replace invitation" })).toBeVisible();
  await expect(page.getByRole("button", { name:"Revoke" })).toHaveCount(0);
  await page.getByRole("button", { name:"Replace invitation" }).click();
  await expect(page.getByRole("button", { name:"Revoke" })).toBeVisible();
  expect(prepareCount).toBe(3);
});

test("pending Pot actions remain disabled across refresh and confirmed lifecycle changes replace them", async ({ page }) => {
  const creator = qaWallets.wallets.CREATOR.publicKey;
  const potId = "POT-A0000002";
  let state = {
    lifecycle:{ name:"Collecting" },
    round_funded:false,
    contribution_count:2
  };
  let transactions = [{
    id:"contribution-pending",
    method:"contribute",
    status:"Submitted",
    hash:"cd".repeat(32)
  }];
  await installControlledWallet(page, creator);
  await page.route("**/api/me", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ authenticated:true, address:creator })
  }));
  await page.route(`**/api/pots/${potId}`, route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({
      pot:{ potId, name:"Round dashboard", targetCount:3, fixedContribution:"10000000" },
      onChain:{
        pot_id:potId,
        name:"Round dashboard",
        creator,
        curator:creator,
        members:[creator],
        active_count:3,
        target_count:3,
        fixed_contribution:"10000000",
        ...state,
        election_open:false,
        failure_review_open:false,
        round:1,
        payout_done_count:0
      },
      potActivityState:{ available:true, source:"confirmed_application_transactions", invitations:[], exitRequests:[] }
    })
  }));
  await page.route("**/api/transactions?*", route => route.fulfill({
    status:200,
    contentType:"application/json",
    body:JSON.stringify({ transactions })
  }));

  await page.goto(`/pots/${potId}`);
  const pendingContribution = page.getByRole("button", { name:"Contribute — pending confirmation" });
  await expect(pendingContribution).toBeDisabled();
  await page.reload();
  await expect(page.getByRole("button", { name:"Contribute — pending confirmation" })).toBeDisabled();

  transactions = [];
  state = { lifecycle:{ name:"PayoutReady" }, round_funded:true, contribution_count:3 };
  await page.reload();
  await expect(page.locator('[data-pot-action="contribute"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name:"Execute payout" })).toBeVisible();
});
