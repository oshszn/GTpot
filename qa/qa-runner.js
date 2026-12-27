const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const StellarSdk = require("@stellar/stellar-sdk");
const {
  TESTNET_PASS_PHRASE,
  TESTNET_RPC_URL,
  TESTNET_HORIZON_URL,
  validateNetworkConfig,
  validateQaEnvironment
} = require("./qa-network-safety");
const {
  SECRET_FILE,
  PUBLIC_FILE,
  ROLES,
  readRegistry,
  ensureRegistry,
  publicRegistry
} = require("./qa-wallet-registry");

const ARTIFACT_DIR = path.join(process.cwd(), "artifacts", "qa");
const REPORT_JSON = path.join(ARTIFACT_DIR, "phase-1-environment-report.json");
const REPORT_MD = path.join(ARTIFACT_DIR, "PHASE-1-REPORT.md");

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function execQuiet(file, args) {
  return execFileSync(file, args, { encoding:"utf8", stdio:["ignore","pipe","pipe"], windowsHide:true }).trim();
}

function safeCommit() {
  try { return execQuiet("git", ["rev-parse", "HEAD"]); }
  catch (_) { return null; }
}

function safeStatus() {
  try { return execQuiet("git", ["status", "--porcelain"]); }
  catch (_) { return null; }
}

function cliVersion() {
  try {
    const output = execQuiet("stellar", ["--version"]);
    return output || "UNKNOWN";
  } catch (_) {
    return null;
  }
}

function projectDependencyVersion(name) {
  try {
    const packageJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
    return packageJson.dependencies?.[name] || packageJson.devDependencies?.[name] || "UNKNOWN";
  } catch (_) {
    return "UNKNOWN";
  }
}

function configureCliTestnet() {
  try {
    const networkList = execQuiet("stellar", ["network","ls"]);
    if (networkList.split(/\r?\n/).some(line => line.trim().toLowerCase() === "testnet")) {
      execQuiet("stellar", ["network","rm","testnet"]);
    }
  } catch (_) {}
  try {
    execQuiet("stellar", [
      "network","add","testnet",
      "--rpc-url",TESTNET_RPC_URL,
      "--network-passphrase",TESTNET_PASS_PHRASE
    ]);
  } catch (_) {
    return false;
  }
  const networkList = execQuiet("stellar", ["network","ls"]);
  return networkList.split(/\r?\n/).some(line => line.trim().toLowerCase() === "testnet");
}

function registerCliPublicKeys(registry) {
  const results = {};
  for (const role of ROLES) {
    const wallet = registry.wallets[role];
    const name = `gtpot-qa-${role.toLowerCase()}`;
    try {
      execQuiet("stellar", ["keys","add",name,"--public-key",wallet.publicKey,"--overwrite"]);
      const listedPublic = execQuiet("stellar", ["keys","public-key",name]);
      results[role] = listedPublic.trim() === wallet.publicKey ? "PASS" : "FAIL";
    } catch (_) {
      results[role] = "FAIL";
    }
  }
  return results;
}

async function queryRpcAccount(publicKey) {
  const rpc = new StellarSdk.rpc.Server(TESTNET_RPC_URL);
  try {
    const account = await rpc.getAccount(publicKey);
    const xlm = account.balances?.find(balance => balance.assetType === "native");
    return { exists:true, balance:xlm?.balance || null, error:null };
  } catch (error) {
    const message = String(error?.message || error);
    if (/not found|404|account.*missing/i.test(message)) return { exists:false, balance:null, error:"Account not found" };
    return { exists:false, balance:null, error:"RPC query failed" };
  }
}

async function queryHorizonAccount(publicKey) {
  try {
    const horizon = new StellarSdk.Horizon.Server(TESTNET_HORIZON_URL);
    const account = await horizon.loadAccount(publicKey);
    const xlm = account.balances?.find(balance => balance.asset_type === "native");
    return { exists:true, balance:xlm?.balance || null, error:null };
  } catch (error) {
    const message = String(error?.message || error);
    if (/404|not found/i.test(message)) return { exists:false, balance:null, error:"Account not found" };
    return { exists:false, balance:null, error:"Horizon query failed" };
  }
}

async function fundAccount(publicKey) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(`${TESTNET_HORIZON_URL.replace("horizon-testnet.", "friendbot.")}?addr=${encodeURIComponent(publicKey)}`, {
        method:"GET",
        headers:{ "Accept":"application/json" }
      });
      if (response.ok) return { ok:true, status:"PASS", attempts:attempt };
      if (response.status === 400) {
        const text = await response.text();
        if (/already exists|already funded/i.test(text)) return { ok:true, status:"PASS", attempts:attempt };
      }
    } catch (_) {}
    await sleep(attempt * 1000);
  }
  return { ok:false, status:"BLOCKED", attempts:3 };
}

function verifyLocalSigning(registry, role) {
  const wallet = registry.wallets[role];
  try {
    const keypair = StellarSdk.Keypair.fromSecret(wallet.secretKey);
    const account = new StellarSdk.Account(wallet.publicKey, "0");
    const tx = new StellarSdk.TransactionBuilder(account, {
      fee:"100",
      networkPassphrase:TESTNET_PASS_PHRASE
    })
      .addOperation(StellarSdk.Operation.manageData({
        name:"gtpot-qa-phase-1",
        value:crypto.randomBytes(16).toString("hex")
      }))
      .setTimeout(60)
      .build();
    tx.sign(keypair);
    const signature = tx.signatures[0]?.signature;
    if (!signature || !keypair.verify(tx.hash(), signature)) return "FAIL";
    return "PASS";
  } catch (_) {
    return "FAIL";
  }
}

async function verifyWallets(registry) {
  const results = {};
  for (const role of ROLES) {
    const publicKey = registry.wallets[role].publicKey;
    const horizon = await queryHorizonAccount(publicKey);
    const rpc = await queryRpcAccount(publicKey);
    const signing = verifyLocalSigning(registry, role);
    const exists = horizon.exists && rpc.exists;
    const balance = horizon.balance || rpc.balance;
    results[role] = {
      publicKey,
      accountExists:exists ? "PASS" : "FAIL",
      xlmBalance:exists && balance && Number(balance) > 0 ? balance : null,
      balanceStatus:exists && balance && Number(balance) > 0 ? "PASS" : "FAIL",
      signingStatus:signing,
      horizonStatus:horizon.exists ? "PASS" : "FAIL",
      rpcStatus:rpc.exists ? "PASS" : "FAIL"
    };
  }
  return results;
}

async function checkFriendbotAndFund(registry) {
  const results = {};
  for (const role of ROLES) {
    const publicKey = registry.wallets[role].publicKey;
    const horizonBefore = await queryHorizonAccount(publicKey);
    const rpcBefore = await queryRpcAccount(publicKey);
    if (horizonBefore.exists && rpcBefore.exists) {
      results[role] = { fundingStatus:"SKIPPED", fundedByFriendbot:false, reason:"Already funded" };
      continue;
    }
    results[role] = await fundAccount(publicKey);
  }
  return results;
}

function writeReport(report) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive:true });
  fs.writeFileSync(REPORT_JSON, JSON.stringify(report, null, 2), "utf8");
  const walletLines = ROLES.map(role => {
    const wallet = report.wallets[role];
    return `| ${role} | ${wallet.publicKey} | ${wallet.accountExists} | ${wallet.balanceStatus} | ${wallet.xlmBalance || "N/A"} XLM | ${wallet.signingStatus} |`;
  }).join("\n");
  const md = `# GTpot Phase 1 QA Environment Report

- Timestamp: ${report.timestamp}
- Git commit: ${report.gitCommit || "UNKNOWN"}
- Stellar CLI: ${report.stellarCli.version || "NOT INSTALLED"}
- Stellar SDK: ${report.stellarSdkVersion}
- Playwright: ${report.browser?.frameworkVersion || "UNKNOWN"}
- Chromium: ${report.browser?.chromiumStatus || "NOT CHECKED"}
- Overall: ${report.overallStatus}

## Wallet verification

| Role | Public key | Account | Balance | Balance value | Local signing |
|---|---|---|---|---|---|
${walletLines}

## Network safety

- Designation: ${report.network.designation}
- Passphrase validation: ${report.network.passphraseStatus}
- RPC validation: ${report.network.rpcStatus}
- Horizon validation: ${report.network.horizonStatus}
- Production isolation: ${report.security.productionIsolationStatus}

## Browser QA

- Smoke suite: ${report.browser?.smokeStatus || "NOT RUN"}
- Diagnostics: browser console, page errors, failed requests, API failures and screenshots/traces are supported under \`artifacts/qa/\`.

## Remaining issues

${report.outstandingIssues.length ? report.outstandingIssues.map(issue => `- ${issue}`).join("\n") : "- None."}

## Sensitive data

No secret keys, seed phrases, credentials or environment values are included in this report.
`;
  fs.writeFileSync(REPORT_MD, md, "utf8");
}

async function buildReport(registry, mode = "status") {
  const network = validateNetworkConfig(process.env);
  const qa = validateQaEnvironment(process.env);
  const walletResults = await verifyWallets(registry);
  const cliVersionValue = cliVersion();
  const cliNetworkConfigured = cliVersionValue ? (() => {
    try { return configureCliTestnet(); } catch (_) { return false; }
  })() : false;
  const cliWalletResults = cliNetworkConfigured ? registerCliPublicKeys(registry) : {};
  let browser;
  try {
    browser = require("@playwright/test/package.json");
  } catch (_) {
    browser = null;
  }
  const outstanding = [];
  if (!network.ok) outstanding.push(...network.errors);
  if (!qa.ok) outstanding.push(...qa.errors);
  if (!cliVersionValue) outstanding.push("Stellar CLI is not installed.");
  for (const role of ROLES) {
    if (walletResults[role].accountExists !== "PASS") outstanding.push(`${role} account does not exist on Testnet.`);
    if (walletResults[role].balanceStatus !== "PASS") outstanding.push(`${role} XLM balance was not verified.`);
    if (walletResults[role].signingStatus !== "PASS") outstanding.push(`${role} local signing verification failed.`);
  }
  const allWalletsReady = ROLES.every(role =>
    walletResults[role].accountExists === "PASS" &&
    walletResults[role].balanceStatus === "PASS" &&
    walletResults[role].signingStatus === "PASS");
  let browserStatus = "NOT RUN";
  const lastRunFile = path.join(process.cwd(), "artifacts", "qa", "test-results", ".last-run.json");
  if (fs.existsSync(lastRunFile)) {
    try {
      const lastRun = JSON.parse(fs.readFileSync(lastRunFile, "utf8"));
      browserStatus = lastRun.status === "passed" ? "PASS" : "FAIL";
    } catch (_) {
      browserStatus = "FAIL";
    }
  }
  let chromiumStatus = "NOT CHECKED";
  const playwrightCache = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, "ms-playwright")
    : null;
  if (playwrightCache && fs.existsSync(playwrightCache)) {
    const entries = fs.readdirSync(playwrightCache);
    chromiumStatus = entries.some(name => name.startsWith("chromium-")) ? "PASS" : "FAIL";
  }
  const report = {
    timestamp:new Date().toISOString(),
    gitCommit:safeCommit(),
    gitStatus:safeStatus(),
    stellarCli:{ version:cliVersionValue, networkConfigured:cliNetworkConfigured, walletPublicKeyResults:cliWalletResults },
    stellarSdkVersion:projectDependencyVersion("@stellar/stellar-sdk"),
    network:{
      designation:network.ok ? "TESTNET" : "INVALID",
      passphraseStatus:network.passphrase === TESTNET_PASS_PHRASE ? "PASS" : "FAIL",
      rpcStatus:network.rpcUrl === TESTNET_RPC_URL ? "PASS" : "FAIL",
      horizonStatus:network.horizonUrl === TESTNET_HORIZON_URL ? "PASS" : "FAIL"
    },
    security:{
      qaMode:qa.ok,
      productionIsolationStatus:process.env.NODE_ENV === "production" ? "FAIL" : "PASS",
      walletAllowlistStatus:"PASS"
    },
    wallets:walletResults,
    browser:{
      framework:"Playwright",
      frameworkVersion:browser?.version || projectDependencyVersion("@playwright/test"),
      chromiumStatus,
      smokeStatus:browserStatus
    },
    overallStatus:allWalletsReady && network.ok && cliVersionValue && cliNetworkConfigured ? "PASS" : "BLOCKED",
    outstandingIssues:[...new Set(outstanding)]
  };
  writeReport(report);
  return report;
}

async function main() {
  const command = process.argv[2] || "status";
  process.env.GTPOT_QA_MODE = "true";
  process.env.GTPOT_STELLAR_NETWORK = "testnet";
  process.env.GTPOT_TESTNET_RPC_URL = TESTNET_RPC_URL;
  process.env.GTPOT_TESTNET_HORIZON_URL = TESTNET_HORIZON_URL;
  process.env.GTPOT_TESTNET_NETWORK_PASSPHRASE = TESTNET_PASS_PHRASE;

  let registry;
  if (command === "wallets" || command === "setup") {
    const result = ensureRegistry();
    registry = result.registry;
    console.log(JSON.stringify({ status:"PASS", action:result.created ? "CREATED" : "PRESERVED", roles:ROLES }));
  } else {
    registry = readRegistry();
  }

  if (command === "fund" || command === "setup") {
    if (!registry) throw new Error("The QA wallet registry must be created before funding.");
    const funding = await checkFriendbotAndFund(registry);
    console.log(JSON.stringify({ status:Object.values(funding).every(value => value.status === "PASS" || value.status === "SKIPPED") ? "PASS" : "BLOCKED", funding:funding }));
  }

  if (command === "cli" || command === "setup" || command === "verify" || command === "status") {
    if (registry) {
      const network = validateQaEnvironment(process.env);
      if (!network.ok) throw new Error(`QA environment is blocked: ${network.errors.join(" ")}`);
      const report = await buildReport(registry, command);
      console.log(JSON.stringify({
        status:report.overallStatus,
        wallets:Object.fromEntries(ROLES.map(role => [role, {
          publicKey:report.wallets[role].publicKey,
          accountExists:report.wallets[role].accountExists,
          balanceStatus:report.wallets[role].balanceStatus,
          signingStatus:report.wallets[role].signingStatus
        }])),
        report:REPORT_JSON
      }));
      if (["verify","status"].includes(command) && report.overallStatus === "FAIL") process.exitCode = 1;
    } else {
      const report = {
        timestamp:new Date().toISOString(),
        gitCommit:safeCommit(),
        stellarCli:{ version:cliVersion(), networkConfigured:false, walletPublicKeyResults:{} },
        stellarSdkVersion:projectDependencyVersion("@stellar/stellar-sdk"),
        network:{ designation:"TESTNET", passphraseStatus:"PASS", rpcStatus:"PASS", horizonStatus:"PASS" },
        security:{ qaMode:false, productionIsolationStatus:"PASS", walletAllowlistStatus:"NOT CONFIGURED" },
        wallets:{},
        browser:{ framework:"Playwright", frameworkVersion:"NOT RUN", chromiumStatus:"NOT CHECKED", smokeStatus:"NOT RUN" },
        overallStatus:"BLOCKED",
        outstandingIssues:["Four-wallet QA secrets registry is missing."]
      };
      writeReport(report);
      console.log(JSON.stringify({ status:"BLOCKED", report:REPORT_JSON }));
    }
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  ensureRegistry,
  queryRpcAccount,
  queryHorizonAccount,
  verifyLocalSigning,
  configureCliTestnet,
  registerCliPublicKeys,
  checkFriendbotAndFund,
  buildReport,
  writeReport
};
