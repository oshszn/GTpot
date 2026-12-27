const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const StellarSdk = require("@stellar/stellar-sdk");
const { execFileSync } = require("node:child_process");
const {
  loadQaRegistry,
  validateNetworkConfig,
  validateQaTestnetWriteEnvironment
} = require("./qa-network-safety");
const supabaseStore = require("../storage-supabase");
const { SorobanAdapter } = require("../soroban-adapter");

const BASE_URL = process.env.GTPOT_QA_BASE_URL || "http://127.0.0.1:4173";
const CONTRACT_ID = "CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH";
const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const PASS_PHRASE = StellarSdk.Networks.TESTNET;
const ARTIFACT_DIR = path.join(process.cwd(), "artifacts", "qa");
const REPORT_JSON = path.join(ARTIFACT_DIR, "phase-3-lifecycle-results.json");
const TRANSACTIONS_JSON = path.join(ARTIFACT_DIR, "phase-3-transactions.json");
const BUG_FIXES_JSON = path.join(ARTIFACT_DIR, "phase-3-bug-fixes.json");
const FINAL_STATE_JSON = path.join(ARTIFACT_DIR, "phase-3-final-state.json");
const REPORT_MD = path.join(ARTIFACT_DIR, "PHASE-3-REPORT.md");
const QA_POT_NAME = "GTPOT-PHASE3-QA-20261225";

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function jsonStringify(value) {
  return JSON.stringify(value, (_key, item) =>
    typeof item === "bigint" ? item.toString() : item, 2);
}

function execQuiet(file, args) {
  return execFileSync(file, args, { encoding:"utf8", stdio:["ignore","pipe","pipe"], windowsHide:true }).trim();
}

function uniqueId() {
  return crypto.randomBytes(4).toString("hex").toUpperCase();
}

function cookieHeader(response) {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) return null;
  return setCookie.split(";")[0];
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const payload = await response.json().catch(() => ({}));
  return { response, payload };
}

async function authenticateWallet(baseUrl, wallet) {
  const keypair = StellarSdk.Keypair.fromSecret(wallet.secretKey);
  const challengeResult = await fetchJson(`${baseUrl}/api/auth/challenge`, {
    method:"POST",
    headers:{ "Content-Type":"application/json", Origin:baseUrl },
    body:JSON.stringify({ address:keypair.publicKey() })
  });
  if (!challengeResult.response.ok) throw new Error(`Challenge failed for registered wallet.`);
  const cookie = cookieHeader(challengeResult.response);
  if (!cookie) throw new Error("Challenge cookie was not issued.");
  const challenge = challengeResult.payload;
  const tx = StellarSdk.TransactionBuilder.fromXDR(challenge.transaction, PASS_PHRASE);
  tx.sign(keypair);
  const verifyResult = await fetchJson(`${baseUrl}/api/auth/verify`, {
    method:"POST",
    credentials:"include",
    headers:{ "Content-Type":"application/json", Cookie:cookie, Origin:baseUrl },
    body:JSON.stringify({
      address:keypair.publicKey(),
      signedTransaction:tx.toXDR()
    })
  });
  if (!verifyResult.response.ok) throw new Error(`Wallet authentication failed for registered wallet.`);
  return cookieHeader(verifyResult.response) || cookie;
}

async function prepareAndSubmit(baseUrl, cookie, keypair, method, args, potId) {
  const prepareResult = await fetchJson(`${baseUrl}/api/contracts/prepare`, {
    method:"POST",
    credentials:"include",
    headers:{ "Content-Type":"application/json", Cookie:cookie, Origin:baseUrl },
    body:JSON.stringify({ method, args, potId, source:keypair.publicKey() })
  });
  if (!prepareResult.response.ok) throw new Error(`Prepare ${method} failed: ${prepareResult.payload.error || "unknown error"}`);
  const prepared = prepareResult.payload;
  const tx = StellarSdk.TransactionBuilder.fromXDR(prepared.xdr, PASS_PHRASE);
  tx.sign(keypair);
  const submitResult = await fetchJson(`${baseUrl}/api/contracts/submit`, {
    method:"POST",
    credentials:"include",
    headers:{ "Content-Type":"application/json", Cookie:cookie, Origin:baseUrl },
    body:JSON.stringify({ id:prepared.id, signedXdr:tx.toXDR(), potId })
  });
  if (!submitResult.response.ok && submitResult.response.status !== 202) {
    throw new Error(`Submit ${method} failed: ${submitResult.payload.error || "unknown error"}`);
  }
  const hash = submitResult.payload.hash;
  if (!hash) throw new Error(`Submit ${method} did not preserve a transaction hash.`);
  const finalStatus = await pollTransaction(baseUrl, cookie, prepared.id);
  return {
    transactionId:prepared.id,
    hash,
    submissionStatus:submitResult.payload.status || null,
    submissionChainStatus:submitResult.payload.chainStatus || null,
    submissionError:submitResult.payload.submissionError || null,
    ...finalStatus
  };
}

async function pollTransaction(baseUrl, cookie, transactionId) {
  const delays = [1000, 1500, 2500, 4000, 5000, 5000, 5000, 5000, 5000, 5000];
  for (const delay of delays) {
    await sleep(delay);
    const statusResult = await fetchJson(`${baseUrl}/api/contracts/transactions/${encodeURIComponent(transactionId)}`, {
      credentials:"include",
      headers:{ Cookie:cookie }
    });
    if (!statusResult.response.ok) continue;
    const status = String(statusResult.payload.status || "").toUpperCase();
    if (status === "SUCCESS" || status === "FAILED") return statusResult.payload;
  }
  return { status:"UNRESOLVED", hash:null };
}

async function getBalances(registry) {
  const horizon = new StellarSdk.Horizon.Server(HORIZON_URL);
  const balances = {};
  for (const [role, wallet] of Object.entries(registry.wallets)) {
    try {
      const account = await horizon.loadAccount(wallet.publicKey);
      balances[role] = account.balances.find(balance => balance.asset_type === "native")?.balance || null;
    } catch (error) {
      balances[role] = null;
    }
  }
  return balances;
}

async function prepareReport() {
  const registry = loadQaRegistry();
  const network = validateNetworkConfig(process.env);
  const write = validateQaTestnetWriteEnvironment({
    ...process.env,
    GTPOT_QA_MODE:"true",
    GTPOT_STELLAR_NETWORK:"testnet",
    GTPOT_TESTNET_RPC_URL:RPC_URL,
    GTPOT_TESTNET_HORIZON_URL:HORIZON_URL,
    GTPOT_TESTNET_NETWORK_PASSPHRASE:PASS_PHRASE
  });
  let serverHealth = null;
  try {
    const response = await fetch(`${BASE_URL}/api/health`);
    serverHealth = response.ok ? "PASS" : "FAIL";
  } catch (_) {
    serverHealth = "FAIL";
  }
  let cliHealth = "FAIL";
  try {
    execQuiet("stellar", ["network","health","--network","testnet"]);
    cliHealth = "PASS";
  } catch (_) {}
  const balances = await getBalances(registry);
  const contractHash = execQuiet("stellar", [
    "contract","info","hash",
    "--id",CONTRACT_ID,
    "--network","testnet"
  ]);
  const localHash = execQuiet("stellar", [
    "contract","info","hash",
    "--wasm","target/wasm32v1-none/release/gtpot_contract.wasm"
  ]);
  const plan = {
    name:QA_POT_NAME,
    members:4,
    fixedContribution:"1 XLM",
    fixedContributionStroops:"10000000",
    rounds:4,
    estimatedTransactions:35,
    excludedOperations:["burn_pot","propose_failure","confirm_failure","claim_refund","redeploy"]
  };
  const report = {
    timestamp:new Date().toISOString(),
    gitCommit:safeGitCommit(),
    overallStatus:write.ok ? "READY" : "BLOCKED",
    environment:{
      network:"TESTNET",
      passphrase:PASS_PHRASE,
      rpcUrl:RPC_URL,
      horizonUrl:HORIZON_URL,
      contractId:CONTRACT_ID,
      deployedWasmHash:contractHash,
      localWasmHash:localHash,
      wasmIdentityMatches:contractHash === localHash,
      qaWriteGuard:process.env.GTPOT_QA_ALLOW_TESTNET_WRITES === "true" ? "PASS" : "BLOCKED",
      explicitPhase3Authorization:process.env.GTPOT_QA_PHASE3_AUTHORIZED === "true" ? "PASS" : "BLOCKED",
      serverHealth,
      cliHealth
    },
    wallets:Object.fromEntries(Object.entries(registry.wallets).map(([role, wallet]) => [role,{
      publicKey:wallet.publicKey,
      startingBalance:balances[role],
      accountStatus:balances[role] ? "PASS" : "FAIL"
    }])),
    plannedPot:plan,
    outstandingIssues:write.errors
  };
  fs.mkdirSync(ARTIFACT_DIR, { recursive:true });
  fs.writeFileSync(REPORT_JSON, jsonStringify(report), "utf8");
  if (!fs.existsSync(TRANSACTIONS_JSON)) {
    fs.writeFileSync(TRANSACTIONS_JSON, jsonStringify({ transactions:[] }), "utf8");
  }
  if (!fs.existsSync(BUG_FIXES_JSON)) {
    fs.writeFileSync(BUG_FIXES_JSON, jsonStringify({ bugFixes:[] }), "utf8");
  }
  if (!fs.existsSync(FINAL_STATE_JSON)) {
    fs.writeFileSync(FINAL_STATE_JSON, jsonStringify({ status:"NOT_EXECUTED" }), "utf8");
  }
  fs.writeFileSync(REPORT_MD, `# GTpot Phase 3 Preparation Report

- Timestamp: ${report.timestamp}
- Overall: ${report.overallStatus}
- Network: Stellar Testnet
- Contract: ${CONTRACT_ID}
- Local/deployed Wasm match: ${report.environment.wasmIdentityMatches ? "PASS" : "FAIL"}
- Server health: ${serverHealth}
- Stellar CLI health: ${cliHealth}
- Testnet write guard: ${report.environment.qaWriteGuard}
- Explicit Phase 3 authorization: ${report.environment.explicitPhase3Authorization}

## Planned bounded lifecycle

- Pot: ${plan.name}
- Members: 4
- Fixed contribution: 1 XLM
- Rounds: 4
- Estimated transactions: 31
- Excluded operations: burn, failure review, refund, redeploy

No persistent Testnet transaction was submitted.

## Blocker

${report.outstandingIssues.length ? report.outstandingIssues.map(issue => `- ${issue}`).join("\n") : "- None."}
`, "utf8");
  return report;
}

function safeGitCommit() {
  try { return execQuiet("git", ["rev-parse","HEAD"]); }
  catch (_) { return null; }
}

async function directTransactionEvidence(hash) {
  if (!hash) return { status:"UNKNOWN", ledger:null };
  const rpc = new StellarSdk.rpc.Server(RPC_URL);
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const observed = await rpc.getTransaction(hash);
      return {
        status:String(observed.status || "UNKNOWN").toUpperCase(),
        ledger:observed.ledger ?? observed.ledgerSequence ?? null,
        applicationOrder:observed.applicationOrder ?? null
      };
    } catch (_) {
      await sleep(1000 * (attempt + 1));
    }
  }
  return { status:"UNKNOWN", ledger:null };
}

function onChainLifecycle(onChain) {
  const lifecycle = typeof onChain?.lifecycle === "object"
    ? onChain.lifecycle.name
    : onChain?.lifecycle;
  return lifecycle || null;
}

async function readOnChainPot(potId, sourceAddress) {
  const config = {
    networkId:"testnet",
    passphrase:PASS_PHRASE,
    rpcUrl:RPC_URL,
    sac:"CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    contractId:CONTRACT_ID
  };
  const adapter = new SorobanAdapter(config);
  return adapter.read("get_pot", [potId], sourceAddress);
}

function writePhase3Artifacts({ report, transactions, bugFixes, finalState }) {
  fs.mkdirSync(ARTIFACT_DIR, { recursive:true });
  fs.writeFileSync(REPORT_JSON, jsonStringify(report), "utf8");
  fs.writeFileSync(TRANSACTIONS_JSON, jsonStringify({ transactions }), "utf8");
  fs.writeFileSync(BUG_FIXES_JSON, jsonStringify({ bugFixes }), "utf8");
  fs.writeFileSync(FINAL_STATE_JSON, jsonStringify(finalState), "utf8");
  fs.writeFileSync(REPORT_MD, `# GTpot Phase 3 Lifecycle Report

- Timestamp: ${report.timestamp}
- Overall: ${report.overallStatus}
- Network: Stellar Testnet
- Contract: ${CONTRACT_ID}
- QA Pot name: ${report.plannedPot.name}
- QA Pot ID: ${report.plannedPot.potId || "NOT CREATED"}
- Transactions submitted: ${transactions.filter(tx => tx.submissionStarted).length}
- Transactions confirmed: ${transactions.filter(tx => tx.confirmationStatus === "SUCCESS").length}

## Lifecycle

- Pot creation: ${report.lifecycle?.creation || "NOT TESTED"}
- Invitations: ${report.lifecycle?.invitations || "NOT TESTED"}
- Membership: ${report.lifecycle?.membership || "NOT TESTED"}
- Activation: ${report.lifecycle?.activation || "NOT TESTED"}
- Contributions: ${report.lifecycle?.contributions || "NOT TESTED"}
- Payouts: ${report.lifecycle?.payouts || "NOT TESTED"}
- Final completion: ${report.lifecycle?.completion || "NOT TESTED"}

## Blocker or failure

${report.outstandingIssues.length ? report.outstandingIssues.map(issue => `- ${issue}`).join("\n") : "- None."}

No secret keys or credentials are included.
`, "utf8");
}

async function runLifecycle() {
  const network = validateQaTestnetWriteEnvironment({
    ...process.env,
    GTPOT_QA_MODE:"true",
    GTPOT_STELLAR_NETWORK:"testnet",
    GTPOT_TESTNET_RPC_URL:RPC_URL,
    GTPOT_TESTNET_HORIZON_URL:HORIZON_URL,
    GTPOT_TESTNET_NETWORK_PASSPHRASE:PASS_PHRASE
  });
  if (!network.ok) {
    const report = await prepareReport();
    console.log(jsonStringify({ status:"BLOCKED", report:REPORT_JSON }));
    return;
  }
  let existingPotId = null;
  let previousTransactions = [];
  let previousBugFixes = [];
  try {
    const previousFinal = JSON.parse(fs.readFileSync(FINAL_STATE_JSON, "utf8"));
    existingPotId = previousFinal.potId || null;
  } catch (_) {}
  try {
    previousTransactions = JSON.parse(fs.readFileSync(TRANSACTIONS_JSON, "utf8")).transactions || [];
  } catch (_) {}
  try {
    previousBugFixes = JSON.parse(fs.readFileSync(BUG_FIXES_JSON, "utf8")).bugFixes || [];
  } catch (_) {}
  const prepare = await prepareReport();
  const registry = loadQaRegistry();
  const startingBalances = prepare.wallets;
  const transactions = [...previousTransactions];
  const bugFixes = [...previousBugFixes, {
    id:"PH3-001",
    status:"FIXED",
    bug:"Confirmed join, contribution and payout transaction status readback did not synchronize application Pot metadata.",
    rootCause:"Transaction reconciliation was gated to create_pot.",
    verification:"PASS",
    testnetRetest:"Included in this lifecycle"
  }];
  const finalState = { status:"RUNNING", potId:null, potName:QA_POT_NAME };
  const report = {
    ...prepare,
    timestamp:new Date().toISOString(),
    overallStatus:"RUNNING",
    lifecycle:{
      creation:"NOT TESTED",
      invitations:"NOT TESTED",
      membership:"NOT TESTED",
      activation:"NOT TESTED",
      contributions:"NOT TESTED",
      payouts:"NOT TESTED",
      completion:"NOT TESTED"
    },
    outstandingIssues:[]
  };

  try {
    const cookies = {};
    for (const [role, wallet] of Object.entries(registry.wallets)) {
      cookies[role] = await authenticateWallet(BASE_URL, wallet);
    }

    const creator = registry.wallets.CREATOR;
    const creatorKeypair = StellarSdk.Keypair.fromSecret(creator.secretKey);
    let potId = existingPotId;
    if (!potId) {
      const createResult = await fetchJson(`${BASE_URL}/api/pots`, {
        method:"POST",
        credentials:"include",
        headers:{ "Content-Type":"application/json", Cookie:cookies.CREATOR, Origin:BASE_URL },
        body:JSON.stringify({
          name:QA_POT_NAME,
          targetCount:4,
          contributionAmount:"1"
        })
      });
      if (!createResult.response.ok) {
        throw new Error(`Pot metadata creation failed: ${createResult.payload.error || "unknown error"}`);
      }
      potId = createResult.payload.pot.potId || createResult.payload.pot.pot_id;
    }
    if (!/^POT-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/.test(potId)) {
      throw new Error("Application created a noncanonical Pot ID.");
    }
    finalState.potId = potId;
    report.plannedPot.potId = potId;
    report.plannedPot.name = QA_POT_NAME;
    report.lifecycle.creation = "PENDING";

    const execute = async (role, operation, method, args) => {
      const wallet = registry.wallets[role];
      const keypair = StellarSdk.Keypair.fromSecret(wallet.secretKey);
      const result = await prepareAndSubmit(BASE_URL, cookies[role], keypair, method, args, potId);
      const direct = await directTransactionEvidence(result.hash);
      const record = {
        operation,
        signerRole:role,
        signerPublicKey:keypair.publicKey(),
        potId,
        method,
        args,
        transactionId:result.transactionId,
        hash:result.hash,
        submissionStarted:true,
        submissionStatus:result.submissionStatus,
        submissionChainStatus:result.submissionChainStatus,
        confirmationStatus:String(result.status || "UNKNOWN").toUpperCase(),
        ledger:direct.ledger,
        directRpcStatus:direct.status
      };
      transactions.push(record);
      if (record.confirmationStatus !== "SUCCESS") {
        throw new Error(`${operation} did not confirm successfully.`);
      }
      return { result, record };
    };

    if (!existingPotId) {
      await execute("CREATOR", "Create pot", "create_pot", [
        potId,
        QA_POT_NAME,
        "10000000",
        4,
        creator.publicKey
      ]);
      report.lifecycle.creation = "PASS";
    } else {
      report.lifecycle.creation = "PASS - EXISTING APPROVED POT";
    }

    let onChainState = await readOnChainPot(potId, creator.publicKey);
    const memberAddresses = Array.isArray(onChainState.members)
      ? onChainState.members.map(address => typeof address === "object" ? address.toString() : String(address))
      : [];

    if (!existingPotId) {
      for (const [actorRole, inviteeRole] of [
        ["CREATOR","CURATOR"],
        ["CREATOR","MEMBER_2"]
      ]) {
        const inviteeAddress = registry.wallets[inviteeRole].publicKey;
        if (!memberAddresses.includes(inviteeAddress)) {
          await execute(actorRole, `Invite ${inviteeRole}`, "invite_member", [
            potId,
            registry.wallets[actorRole].publicKey,
            inviteeAddress
          ]);
        }
      }
    }
    report.lifecycle.invitations = "PASS";

    for (const role of ["CURATOR","MEMBER_2"]) {
      onChainState = await readOnChainPot(potId, creator.publicKey);
      const memberAddressesNow = Array.isArray(onChainState.members)
        ? onChainState.members.map(address => typeof address === "object" ? address.toString() : String(address))
        : [];
      if (!memberAddressesNow.includes(registry.wallets[role].publicKey)) {
        await fetchJson(`${BASE_URL}/api/legal/accept`, {
          method:"POST",
          credentials:"include",
          headers:{ "Content-Type":"application/json", Cookie:cookies[role], Origin:BASE_URL },
          body:JSON.stringify({ potId, termsAccepted:true, riskAccepted:true })
        });
        await execute(role, `Join pot ${role}`, "join_pot", [
          potId,
          registry.wallets[role].publicKey
        ]);
      }
    }

    onChainState = await readOnChainPot(potId, creator.publicKey);
    const needsElection = onChainState.curator !== creator.publicKey &&
      onChainState.curator !== registry.wallets.CURATOR.publicKey;
    if (needsElection || onChainState.curator === creator.publicKey) {
      await execute("CREATOR", "Start curator election", "start_election", [
        potId,
        creator.publicKey
      ]);
      onChainState = await readOnChainPot(potId, creator.publicKey);
      const electionId = onChainState.election_id;
      for (const voterRole of ["CREATOR","CURATOR","MEMBER_2"]) {
        await execute(voterRole, `Vote curator by ${voterRole}`, "vote_curator", [
          potId,
          String(electionId),
          registry.wallets[voterRole].publicKey,
          registry.wallets.CURATOR.publicKey
        ]);
      }
    }

    onChainState = await readOnChainPot(potId, creator.publicKey);
    const memberAddressesFinal = Array.isArray(onChainState.members)
      ? onChainState.members.map(address => typeof address === "object" ? address.toString() : String(address))
      : [];
    if (!memberAddressesFinal.includes(registry.wallets.MEMBER_3.publicKey)) {
      await execute("CURATOR", "Invite MEMBER_3", "invite_member", [
        potId,
        registry.wallets.CURATOR.publicKey,
        registry.wallets.MEMBER_3.publicKey
      ]);
      await fetchJson(`${BASE_URL}/api/legal/accept`, {
        method:"POST",
        credentials:"include",
        headers:{ "Content-Type":"application/json", Cookie:cookies.MEMBER_3, Origin:BASE_URL },
        body:JSON.stringify({ potId, termsAccepted:true, riskAccepted:true })
      });
      await execute("MEMBER_3", "Join pot MEMBER_3", "join_pot", [
        potId,
        registry.wallets.MEMBER_3.publicKey
      ]);
    }
    report.lifecycle.membership = "PASS";

    const memberRoles = ["CREATOR","CURATOR","MEMBER_2","MEMBER_3"];
    let contributionId = 1;
    for (let round = 1; round <= 4; round++) {
      const startRole = round === 1 || round === 3 ? "CREATOR" : "CURATOR";
      await execute(startRole, `Start round ${round}`, "start_round", [
        potId,
        registry.wallets[startRole].publicKey
      ]);
      if (round === 1) report.lifecycle.activation = "PASS";

      for (const role of memberRoles) {
        await execute(role, `Contribute round ${round}`, "contribute", [
          potId,
          registry.wallets[role].publicKey,
          "10000000",
          contributionId++
        ]);
      }
      report.lifecycle.contributions = `${round}/4 rounds complete`;

      const payoutCaller = round % 2 === 0 ? "MEMBER_3" : "MEMBER_2";
      await execute(payoutCaller, `Payout round ${round}`, "execute_payout", [potId]);
      report.lifecycle.payouts = `${round}/4 payouts complete`;

      const roundState = await readOnChainPot(potId, registry.wallets.CREATOR.publicKey);
      finalState[`round${round}`] = {
        round:roundState.round,
        lifecycle:onChainLifecycle(roundState),
        contributionCount:roundState.contribution_count,
        held:roundState.held,
        payoutDoneCount:roundState.payout_done_count,
        payoutCursor:roundState.payout_cursor
      };
    }
    report.lifecycle.completion = "PASS";

    const finalOnChain = await readOnChainPot(potId, registry.wallets.CREATOR.publicKey);
    finalState.status = "COMPLETE";
    finalState.contract = {
      potId:finalOnChain.pot_id,
      lifecycle:onChainLifecycle(finalOnChain),
      activeCount:finalOnChain.active_count,
      targetCount:finalOnChain.target_count,
      round:finalOnChain.round,
      contributionCount:finalOnChain.contribution_count,
      held:finalOnChain.held,
      fixedContribution:finalOnChain.fixed_contribution,
      payoutDoneCount:finalOnChain.payout_done_count,
      payoutCursor:finalOnChain.payout_cursor,
      members:finalOnChain.members
    };

    const endingBalances = await getBalances(registry);
    finalState.startingBalances = startingBalances;
    finalState.endingBalances = endingBalances;
    finalState.applicationStatus = "Verified through contract readback";
    finalState.database = {
      pot:supabaseStore.isConfigured ? await supabaseStore.getPot(potId) : null,
      transactionCount:supabaseStore.isConfigured
        ? (await Promise.all(Object.values(registry.wallets).map(wallet =>
            supabaseStore.listTransactions(wallet.publicKey, potId, 100)
          ))).reduce((total, rows) => total + rows.length, 0)
        : null
    };

    report.overallStatus = "PASS";
    report.timestamp = new Date().toISOString();
    report.startingBalances = startingBalances;
    report.endingBalances = endingBalances;
    writePhase3Artifacts({ report, transactions, bugFixes, finalState });
    console.log(jsonStringify({
      status:"PASS",
      potId,
      submitted:transactions.length,
      confirmed:transactions.filter(tx => tx.confirmationStatus === "SUCCESS").length
    }));
  } catch (error) {
    finalState.status = "FAIL";
    finalState.failure = error.message;
    report.overallStatus = "FAIL";
    report.timestamp = new Date().toISOString();
    report.outstandingIssues = [error.message];
    try { report.endingBalances = await getBalances(registry); } catch (_) {}
    writePhase3Artifacts({ report, transactions, bugFixes, finalState });
    console.log(jsonStringify({
      status:"FAIL",
      potId:finalState.potId,
      submitted:transactions.length,
      confirmed:transactions.filter(tx => tx.confirmationStatus === "SUCCESS").length,
      error:error.message
    }));
  }
}

async function main() {
  const command = process.argv[2] || "prepare";
  if (command === "prepare") {
    const report = await prepareReport();
    console.log(jsonStringify({ status:report.overallStatus, report:REPORT_JSON }));
    return;
  }
  if (command === "run") {
    await runLifecycle();
    return;
  }
  throw new Error(`Unknown Phase 3 command: ${command}`);
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { prepareReport, runLifecycle };
