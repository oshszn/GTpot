const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const StellarSdk = require("@stellar/stellar-sdk");
const {
  loadQaRegistry,
  validateNetworkConfig
} = require("../qa-network-safety");

const TESTNET = StellarSdk.Networks.TESTNET;
const registry = loadQaRegistry();
const roles = ["CREATOR", "CURATOR", "MEMBER_2", "MEMBER_3"];
const potIds = ["POT-4D28E9B9", "POT-43F054BA"];
const diagnostics = {
  consoleErrors: [],
  pageErrors: [],
  failedRequests: [],
  failedApiResponses: []
};

if (!validateNetworkConfig(process.env).ok) {
  throw new Error("Phase 4 browser tests require validated Testnet configuration.");
}

async function createWalletPage(browser, role, options = {}) {
  const wallet = registry.wallets[role];
  const context = await browser.newContext();
  const signingEvents = [];
  await context.route("**/wallet-kit.bundle.js", route => route.fulfill({
    status: 200,
    contentType: "application/javascript",
    body: ""
  }));
  await context.route("https://**/*", route => route.abort());
  const page = await context.newPage();
  await page.exposeFunction("__gtpotQaSign", async (xdr, address, passphrase) => {
    if (address !== wallet.publicKey || passphrase !== TESTNET) {
      throw new Error("The controlled QA wallet rejected an unexpected account or network.");
    }
    if (options.rejectSigning) throw new Error("User rejected request");
    const transaction = StellarSdk.TransactionBuilder.fromXDR(xdr, passphrase);
    const operations = transaction.operations || [];
    const authChallenge = transaction.source !== address &&
      operations.length > 0 && operations.every(operation => operation.type === "manageData");
    const contractOperation = transaction.source === address &&
      operations.length > 0 && operations.every(operation => operation.type === "invokeHostFunction");
    if (!authChallenge && !contractOperation) {
      throw new Error("The controlled QA wallet refused an unrecognized transaction.");
    }
    signingEvents.push(authChallenge ? "SEP-10 challenge" : "Soroban transaction");
    transaction.sign(StellarSdk.Keypair.fromSecret(wallet.secretKey));
    return { signedTxXdr: transaction.toXDR(), signerAddress: address };
  });
  await context.addInitScript(({ address, passphrase, wrongNetwork }) => {
    const module = {
      productId: "varial",
      productName: "Varial QA Wallet",
      productIcon: null,
      isAvailable: async () => true,
      getAddress: async () => ({ address }),
      disconnect: async () => {}
    };
    window.GTPotWalletKit = {
      init() {
        const walletKit = {
          modules: [module],
          selectedModule: module,
          setNetwork() {},
          setWallet() {},
          getNetwork: async () => ({
            networkPassphrase: wrongNetwork ? "Public Global Stellar Network ; September 2015" : passphrase
          }),
          fetchAddress: async () => ({ address }),
          signTransaction: async (xdr, options) =>
            window.__gtpotQaSign(xdr, options.address, options.networkPassphrase),
          disconnect: async () => {}
        };
        return { modules: [module], StellarWalletsKit: walletKit };
      }
    };
  }, {
    address: wallet.publicKey,
    passphrase: TESTNET,
    wrongNetwork: Boolean(options.wrongNetwork)
  });
  page.on("console", message => {
    if (message.type() === "error") diagnostics.consoleErrors.push(message.text());
  });
  page.on("pageerror", error => diagnostics.pageErrors.push(error.message));
  page.on("requestfailed", request => {
    diagnostics.failedRequests.push({
      url: request.url(),
      failure: request.failure()?.errorText || "unknown"
    });
  });
  page.on("response", response => {
    const expectedUnauthenticated = response.url().includes("/api/me") && response.status() === 401;
    if (response.url().includes("/api/") && response.status() >= 400 && !expectedUnauthenticated) {
      diagnostics.failedApiResponses.push({ url: response.url(), status: response.status() });
    }
  });
  return { context, page, wallet, signingEvents };
}

async function connectWallet(page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Connect Wallet" }).click();
  const verified = page.waitForResponse(response =>
    response.url().includes("/api/auth/verify") && response.request().method() === "POST");
  await page.locator("#walletModal [data-wallet='varial']").click();
  const response = await verified;
  expect(response.status()).toBe(200);
  await expect(page.locator("#walletModal")).toBeHidden();
  await expect(page.locator("#toast")).toContainText("Wallet connected");
}

test.afterAll(() => {
  const artifactDirectory = path.join(process.cwd(), "artifacts", "qa");
  fs.mkdirSync(artifactDirectory, { recursive: true });
  fs.writeFileSync(
    path.join(artifactDirectory, "phase-4-browser-diagnostics.json"),
    JSON.stringify(diagnostics, null, 2),
    "utf8"
  );
});

test("four existing wallets authenticate in-browser and read the completed QA Pots", async ({ browser }) => {
  for (const role of roles) {
    const { context, page, wallet } = await createWalletPage(browser, role);
    try {
      await connectWallet(page);
      const session = await page.evaluate(async () => {
        const response = await fetch("/api/me", { credentials: "include" });
        return { status: response.status, payload: await response.json() };
      });
      expect(session.status).toBe(200);
      expect(session.payload.address).toBe(wallet.publicKey);

      const potsToRead = role === "CREATOR"
        ? potIds
        : [potIds[roles.indexOf(role) % potIds.length]];
      let onChainPotName;
      for (const potId of potsToRead) {
        const potResponse = page.waitForResponse(response =>
          response.url().includes(`/api/pots/${potId}`) && response.request().method() === "GET");
        await page.goto(`/pots/${potId}`);
        const response = await potResponse;
        expect(response.status()).toBe(200);
        const payload = await response.json();
        expect(payload.onChain.pot_id).toBe(potId);
        expect(payload.onChain.members).toEqual(roles.map(name => registry.wallets[name].publicKey));
        expect(Number(payload.onChain.active_count)).toBe(4);
        expect(Number(payload.onChain.target_count)).toBe(4);
        expect(Number(payload.onChain.round)).toBe(4);
        expect(Number(payload.onChain.payout_done_count)).toBe(4);
        expect(String(payload.onChain.held)).toBe("0");
        onChainPotName = payload.onChain.name;
        await expect(page.getByRole("heading", { name: payload.pot.name })).toBeVisible();
        await expect(page.getByText(/Completed|6/).first()).toBeVisible();
      }

      await page.goto("/pots");
      await expect(page.getByRole("heading", { name: "My Pots" })).toBeVisible();
      const potCard = page.getByRole("article").filter({ hasText: potIds[0] })
        .getByRole("heading", { name: onChainPotName });
      await expect(potCard).toBeVisible();
      await page.locator('[data-pot-filter="active"]').click();
      await expect(potCard).toBeHidden();
      await page.locator('[data-pot-filter="completed"]').click();
      await expect(potCard).toBeVisible();

      await page.getByRole("button", { name: "Wallet profile" }).click();
      await page.getByRole("button", { name: "Log out" }).click();
      await expect(page.locator("#toast")).toContainText("Logged out");
      await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    } finally {
      await context.close();
    }
  }
});

test("wallet rejection and wrong network remain explicit and unauthenticated", async ({ browser }) => {
  for (const scenario of [
    { role: "CREATOR", options: { rejectSigning: true }, message: "Connection cancelled." },
    { role: "MEMBER_2", options: { wrongNetwork: true }, message: "Switch your wallet to Stellar Testnet" }
  ]) {
    const { context, page } = await createWalletPage(browser, scenario.role, scenario.options);
    try {
      await page.goto("/");
      await page.getByRole("button", { name: "Connect Wallet" }).click();
      await page.locator("#walletModal [data-wallet='varial']").click();
      await expect(page.locator("#walletModalStatus")).toContainText(scenario.message);
      const session = await page.request.get("/api/me");
      expect(session.status()).toBe(401);
    } finally {
      await context.close();
    }
  }
});

test("missing or stale Pot state is not presented as verified and exposes no Pot actions", async ({ browser }) => {
  const { context, page } = await createWalletPage(browser, "MEMBER_2");
  try {
    await connectWallet(page);
    await page.goto("/pots/POT-A3492E8A");
    await expect(page.getByText("Pot not found on Stellar Testnet")).toBeVisible();
    await expect(page.getByText("No pot actions are available")).toBeVisible();
    await expect(page.locator("[data-pot-action]")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("notifications are scoped to the connected wallet and read state persists in the QA store", async ({ browser }) => {
  for (const role of roles) {
    const { context, page } = await createWalletPage(browser, role);
    try {
      await connectWallet(page);
      await page.goto("/notifications");
      const notification = page.getByRole("article").filter({ hasText: "Phase 4 test notification" });
      await expect(notification).toBeVisible();
      await expect(notification).toContainText(`addressed to ${role}`);
      for (const otherRole of roles.filter(value => value !== role)) {
        await expect(page.getByText(`addressed to ${otherRole}`, { exact: false })).toHaveCount(0);
      }
      if (role === "CREATOR") {
        await notification.getByRole("button", { name: "Mark as read" }).click();
        await expect(notification.getByText("Read")).toBeVisible();
        await page.reload();
        await expect(page.getByText("Phase 4 test notification")).toBeVisible();
        await expect(page.getByText("Read", { exact: true })).toBeVisible();
      }
    } finally {
      await context.close();
    }
  }
});

test("My Pots recovers after an API failure without becoming stuck", async ({ browser }) => {
  const { context, page } = await createWalletPage(browser, "CURATOR");
  try {
    await connectWallet(page);
    await page.route("**/api/pots", route => {
      if (route.request().method() === "GET") {
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "Controlled QA server failure" })
        });
      }
      return route.continue();
    });
    await page.goto("/pots");
    await expect(page.getByText("Pots unavailable")).toBeVisible();
    await page.unroute("**/api/pots");
    await page.reload();
    await expect(page.getByText("Pots unavailable")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "My Pots" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("completed Pots do not offer operations that cannot be performed in their current state", async ({ browser }) => {
  const { context, page } = await createWalletPage(browser, "CREATOR");
  try {
    await connectWallet(page);
    await page.goto(`/pots/${potIds[0]}`);
    for (const action of [
      "start-round", "contribute", "payout", "invite-member", "revoke-invitation",
      "vote-curator", "propose-failure", "confirm-failure", "claim-refund"
    ]) {
      await expect(page.locator(`[data-pot-action="${action}"]`)).toHaveCount(0);
    }
  } finally {
    await context.close();
  }
});

test("round and manager actions follow contract state and wallet role", async ({ browser }) => {
  async function loadFixture(role, lifecycle, funded = false) {
    const { context, page } = await createWalletPage(browser, role);
    await connectWallet(page);
    const potId = "POT-A1111111";
    const members = roles.map(name => registry.wallets[name].publicKey);
    const pot = {
      pot_id: potId,
      name: "Controlled action-state fixture",
      creator: members[0],
      curator: members[1],
      members,
      active_count: 4,
      target_count: 4,
      fixed_contribution: "10000000",
      round: 1,
      contribution_count: funded ? 4 : 2,
      payout_done_count: 0,
      held: funded ? "40000000" : "20000000",
      refund_liability: "0",
      lifecycle,
      round_funded: funded,
      election_open: false,
      failure_review_open: false
    };
    await page.route(`**/api/pots/${potId}`, route => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        pot: { potId, name: pot.name, fixedContribution: "10000000", targetCount: 4 },
        onChain: pot,
        status: "Observed contract state"
      })
    }));
    await page.goto(`/pots/${potId}`);
    return { context, page };
  }

  const creator = await loadFixture("CREATOR", 2);
  try {
    await expect(creator.page.locator('[data-pot-action="start-round"]')).toBeVisible();
    await expect(creator.page.locator('[data-pot-action="invite-member"]')).toBeVisible();
  } finally {
    await creator.context.close();
  }

  const member = await loadFixture("MEMBER_2", 2);
  try {
    await expect(member.page.locator('[data-pot-action="start-round"]')).toHaveCount(0);
    await expect(member.page.locator('[data-pot-action="invite-member"]')).toHaveCount(0);
  } finally {
    await member.context.close();
  }

  const contributor = await loadFixture("MEMBER_2", 3);
  try {
    await expect(contributor.page.locator('[data-pot-action="contribute"]')).toBeVisible();
    await expect(contributor.page.locator('[data-pot-action="start-round"]')).toHaveCount(0);
    await expect(contributor.page.locator('[data-pot-action="payout"]')).toHaveCount(0);
  } finally {
    await contributor.context.close();
  }

  const payoutCaller = await loadFixture("MEMBER_3", 4, true);
  try {
    await expect(payoutCaller.page.locator('[data-pot-action="payout"]')).toBeVisible();
    await expect(payoutCaller.page.locator('[data-pot-action="start-round"]')).toHaveCount(0);
  } finally {
    await payoutCaller.context.close();
  }
});

test("slow create request disables submission and prevents duplicate metadata operations", async ({ browser }) => {
  const { context, page } = await createWalletPage(browser, "CREATOR");
  try {
    await connectWallet(page);
    let potCreationRequests = 0;
    let contractPreparationRequests = 0;
    let transactionSubmissions = 0;
    await page.route("**/api/pots", async route => {
      if (route.request().method() !== "POST") return route.continue();
      potCreationRequests++;
      const response = await route.fetch();
      await new Promise(resolve => setTimeout(resolve, 750));
      await route.fulfill({ response });
    });
    await page.route("**/api/contracts/prepare", route => {
      contractPreparationRequests++;
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Controlled RPC timeout." })
      });
    });
    page.on("request", request => {
      if (request.url().includes("/api/contracts/submit")) transactionSubmissions++;
    });
    await page.goto("/pots/create");
    await page.fill("#potName", "Phase 4 delayed request");
    await page.fill("#amount", "1");
    await page.selectOption("#members", "3");
    const submit = page.locator("#createForm button[type='submit']");
    await submit.click();
    await expect(submit).toBeDisabled();
    await page.locator("#createForm").evaluate(form => form.requestSubmit());
    await expect(page.locator("#toast")).toContainText("Controlled RPC timeout.");
    await expect(submit).toBeEnabled();
    expect(potCreationRequests).toBe(1);
    expect(contractPreparationRequests).toBe(1);
    expect(transactionSubmissions).toBe(0);
  } finally {
    await context.close();
  }
});

test("wallet-signed creation with an unconfirmed Testnet response remains unresolved and is not retried", async ({ browser }) => {
  const { context, page, signingEvents } = await createWalletPage(browser, "CREATOR");
  try {
    await connectWallet(page);
    let submissions = 0;
    page.on("request", request => {
      if (request.url().includes("/api/contracts/submit")) submissions++;
    });
    await page.goto("/pots/create");
    await page.fill("#potName", "Phase 4 unresolved transaction");
    await page.fill("#amount", "1");
    await page.selectOption("#members", "3");
    const submissionResponse = page.waitForResponse(response =>
      response.url().includes("/api/contracts/submit") && response.request().method() === "POST");
    await page.locator("#createForm button[type='submit']").click();
    const response = await submissionResponse;
    const submitted = await response.json();
    expect(response.status()).toBe(202);
    expect(submitted.status).toBe("UNRESOLVED");
    expect(submitted.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(signingEvents).toEqual(["SEP-10 challenge", "Soroban transaction"]);
    await expect(page.locator("#toast")).toContainText("Confirmation is taking longer than expected");
    await expect(page.locator("#toast")).not.toContainText("failed on Stellar Testnet");
    await expect(page.locator("#toast")).not.toContainText("confirmed on Stellar Testnet");
    expect(submissions).toBe(1);

    await page.goto("/transactions");
    const transaction = page.getByRole("article").filter({ hasText: "create pot" });
    await expect(transaction).toContainText("Submitting");
    await expect(transaction).toContainText(submitted.hash);
    await page.reload();
    await expect(page.getByRole("article").filter({ hasText: "create pot" })).toContainText(submitted.hash);
    expect(submissions).toBe(1);
  } finally {
    await context.close();
  }
});
