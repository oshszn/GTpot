const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const test = require("node:test");
const path = require("node:path");
const StellarSdk = require("@stellar/stellar-sdk");
const { createServer, getRuntimeConfig, resolvePublicFile } = require("../server");
const { SorobanAdapter } = require("../soroban-adapter");

const APP_ORIGIN = "https://grouptrustpot.xyz";
const AUTH_DOMAIN = "grouptrustpot.xyz";
const COOKIE_NAME = "__Host-gtpot_session";
const TESTNET = StellarSdk.Networks.TESTNET;

function createMemoryStore() {
  const profiles = new Map();
  const sessions = new Map();
  const authChallenges = new Map();
  const authChallengeRateLimits = new Map();
  const acceptances = [];
  const pots = new Map();
  const transactions = new Map();
  const indexerCheckpoints = new Map();
  return {
    profiles,
    sessions,
    authChallenges,
    authChallengeRateLimits,
    acceptances,
    pots,
    transactions,
    async getProfile(address) {
      return profiles.get(address) || null;
    },
    async getOrCreateProfile(address) {
      if (!profiles.has(address)) profiles.set(address, { address });
      return profiles.get(address);
    },
    async createSession(address, _ttlMs, token = crypto.randomBytes(32).toString("hex")) {
      if (sessions.has(token)) {
        const error = new Error("Session token already exists.");
        error.code = "SESSION_EXISTS";
        throw error;
      }
      sessions.set(token, address);
      return token;
    },
    async getSessionAddress(token) {
      return sessions.get(token) || null;
    },
    async consumeAuthChallengeRateLimit(clientHash) {
      const now = Date.now();
      let bucket = authChallengeRateLimits.get(clientHash);
      if (!bucket || bucket.windowStartedAt <= now - 300000) {
        bucket = { windowStartedAt:now, requestCount:0 };
      }
      if (bucket.requestCount >= 10) {
        authChallengeRateLimits.set(clientHash, bucket);
        return false;
      }
      bucket.requestCount++;
      authChallengeRateLimits.set(clientHash, bucket);
      return true;
    },
    async createAuthChallenge(flowToken, address, transaction, expiresAt) {
      for (const [key, challenge] of authChallenges) {
        if (challenge.expiresAt <= Date.now()) authChallenges.delete(key);
      }
      const key = `${crypto.createHash("sha256").update(flowToken).digest("hex")}:${address}`;
      authChallenges.set(key, { transaction, expiresAt });
      return true;
    },
    async consumeAuthChallenge(flowToken, address) {
      const key = `${crypto.createHash("sha256").update(flowToken).digest("hex")}:${address}`;
      const challenge = authChallenges.get(key);
      if (!challenge) return null;
      authChallenges.delete(key);
      return challenge;
    },
    async deleteSession(token) {
      sessions.delete(token);
    },
    async getIndexerCheckpoint(networkId, contractId) {
      return indexerCheckpoints.get(`${networkId}:${contractId}`) || null;
    },
    async saveIndexerCheckpoint(checkpoint) {
      indexerCheckpoints.set(`${checkpoint.networkId}:${checkpoint.contractId}`, checkpoint);
      return checkpoint;
    },
    async recordLegalAcceptance(record) {
      acceptances.push(record);
      return record;
    },
    async listPots(address) {
      return [...pots.values()].filter(pot => pot.ownerAddress === address ||
        (pot.members || []).includes(address));
    },
    async getPot(potId) {
      return pots.get(potId) || null;
    },
    async upsertPot(pot) {
      pots.set(pot.potId, pot);
      return pot;
    },
    async recordTransaction(transaction) {
      transactions.set(transaction.id, transaction);
      return transaction;
    },
    async claimTransactionSubmission(id, walletAddress, hash) {
      const transaction = transactions.get(id);
      if (!transaction || transaction.walletAddress !== walletAddress ||
          transaction.status !== "Prepared" || transaction.hash) {
        return null;
      }
      const claimed = { ...transaction, status:"Submitting", hash };
      transactions.set(id, claimed);
      return claimed;
    },
    async getTransaction(id) {
      return transactions.get(id) || null;
    },
    async listTransactions(address, potId, limit) {
      return [...transactions.values()]
        .filter(transaction => transaction.walletAddress === address &&
          (!potId || transaction.potId === potId))
        .slice(0, limit);
    },
    async listPotTransactions(potId) {
      return [...transactions.values()]
        .filter(transaction => transaction.potId === potId)
        .sort((left, right) => String(left.createdAt || "").localeCompare(String(right.createdAt || "")));
    }
  };
}

async function startTestServer(t, store = createMemoryStore(), overrides = {}) {
  const serverKeypair = overrides.serverKeypair || StellarSdk.Keypair.random();
  const accountLoader = overrides.accountLoader || (async () => {
    const error = new Error("Account not found.");
    error.response = { status: 404 };
    throw error;
  });
  const server = createServer({
    ...overrides,
    accountLoader,
    store,
    serverKeypair,
    config: {
      production: true,
      port: 0,
      host: "127.0.0.1",
      authDomain: AUTH_DOMAIN,
      appOrigin: APP_ORIGIN,
      sessionCookieName: COOKIE_NAME
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise(resolve => {
    server.closeAllConnections();
    server.close(resolve);
  }));
  return {
    store,
    url: `http://127.0.0.1:${server.address().port}`,
    serverKeypair
  };
}

function jsonHeaders(extra = {}) {
  return {
    Origin: APP_ORIGIN,
    "Content-Type": "application/json",
    ...extra
  };
}

async function requestChallenge(url, address, headers = jsonHeaders()) {
  return fetch(`${url}/api/auth/challenge`, {
    method: "POST",
    headers,
    body: JSON.stringify({ address })
  });
}

async function verifyWallet(url, wallet, challenge, headers = jsonHeaders()) {
  const transaction = StellarSdk.TransactionBuilder.fromXDR(challenge.transaction, TESTNET);
  transaction.sign(wallet);
  const signedTransaction = transaction.toXDR();
  return fetch(`${url}/api/auth/verify`, {
    method: "POST",
    headers,
    body: JSON.stringify({ address: wallet.publicKey(), signedTransaction })
  });
}

async function requestSep10Challenge(url, wallet, extra = "") {
  return fetch(`${url}/api/auth?account=${wallet.publicKey()}${extra}`);
}

function signSep10Challenge(wallet, challenge) {
  const transaction = StellarSdk.TransactionBuilder.fromXDR(challenge.transaction, TESTNET);
  transaction.sign(wallet);
  return transaction.toXDR();
}

async function postSep10Transaction(url, transaction, contentType = "application/json") {
  const body = contentType === "application/json"
    ? JSON.stringify({ transaction })
    : `transaction=${encodeURIComponent(transaction)}`;
  return fetch(`${url}/api/auth`, {
    method:"POST",
    headers:{
      Origin:"https://external-wallet.example",
      "Content-Type":contentType
    },
    body
  });
}

function cookiePair(response, name) {
  const setCookies = response.headers.getSetCookie();
  const value = setCookies.find(cookie => cookie.startsWith(`${name}=`));
  assert.ok(value, `Expected ${name} cookie`);
  return value.split(";")[0];
}

function contractCallXdr(source, method, args) {
  const adapter = new SorobanAdapter({
    contractId:"CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH",
    rpcUrl:"https://soroban-testnet.stellar.org",
    passphrase:TESTNET
  });
  return new StellarSdk.TransactionBuilder(new StellarSdk.Account(source, "1"), {
    fee:"100",
    networkPassphrase:TESTNET
  })
    .addOperation(adapter.operation(method, args))
    .setTimeout(60)
    .build()
    .toXDR();
}

test("public server only serves frontend files and known public assets", async t => {
  const { url } = await startTestServer(t);
  const health = await fetch(`${url}/api/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status:"ok" });
  const page = await fetch(`${url}/`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
  assert.equal(page.headers.get("x-frame-options"), "DENY");
  assert.equal((await fetch(`${url}/pot-utils.js`)).status, 200);
  const knowledge = await fetch(`${url}/pot.md`);
  assert.equal(knowledge.status, 200);
  assert.equal(knowledge.headers.get("content-type"), "text/markdown; charset=utf-8");
  assert.equal(await knowledge.text(), fs.readFileSync(path.resolve(__dirname, "..", "pot.md"), "utf8"));

  for (const privatePath of [
    "/.env.local",
    "/.gtpot-sep10-dev-key",
    "/gtpot-data.json",
    "/server.js",
    "/storage-supabase.js",
    "/supabase/migrations/20261222000000_initial_gtpot_profiles_sessions.sql"
  ]) {
    assert.equal((await fetch(`${url}${privatePath}`)).status, 404, privatePath);
  }

  assert.equal((await fetch(`${url}/assets/fonts/Geist-Regular.woff2`)).status, 200);
  assert.equal((await fetch(`${url}/uploads/public/gtpot-logo-white.svg`)).status, 200);
  assert.equal(resolvePublicFile(path.resolve(__dirname, ".."), "/%2e%2e%2fGTpot/.env.local"), null);
});

test("indexer status endpoint is bounded and reports checkpoint fields", async t => {
  const { url } = await startTestServer(t);
  const response = await fetch(`${url}/api/indexer/status`);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(typeof payload.status, "string");
  assert.equal(payload.worker.status, "not_observed");
  assert.equal(payload.running, null);
  assert.equal(typeof payload.checkpoint, "number");
  assert.ok(Object.prototype.hasOwnProperty.call(payload, "continuation"));
  assert.ok(Object.prototype.hasOwnProperty.call(payload, "lastSuccessfulAt"));
});

test("wallet APIs isolate records and serialize contract amounts safely", async t => {
  const { url, store } = await startTestServer(t);
  const wallet = StellarSdk.Keypair.random();
  const otherWallet = StellarSdk.Keypair.random();
  store.transactions.set("owned", {
    id:"owned",
    walletAddress:wallet.publicKey(),
    potId:"POT-01234567",
    method:"create_pot",
    status:"SUCCESS",
    hash:"test-hash",
    xdr:"signed transaction must not be returned"
  });
  store.transactions.set("other", {
    id:"other",
    walletAddress:otherWallet.publicKey(),
    potId:"POT-01234567",
    method:"contribute",
    status:"SUCCESS",
    hash:"other-hash"
  });
  store.pots.set("POT-01234567", {
    potId:"POT-01234567",
    ownerAddress:wallet.publicKey(),
    members:[wallet.publicKey()],
    targetCount:3,
    fixedContribution:10000000n
  });

  assert.equal((await fetch(`${url}/api/transactions`)).status, 401);
  const challengeResponse = await requestChallenge(url, wallet.publicKey());
  const challenge = await challengeResponse.json();
  const challengeCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const login = await verifyWallet(url, wallet, challenge, jsonHeaders({ Cookie:challengeCookie }));
  const sessionCookie = cookiePair(login, COOKIE_NAME);
  const response = await fetch(`${url}/api/transactions`, { headers:{ Cookie:sessionCookie } });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.deepEqual(payload.transactions.map(transaction => transaction.id), ["owned"]);
  assert.equal("xdr" in payload.transactions[0], false);
  const potsResponse = await fetch(`${url}/api/pots`, { headers:{ Cookie:sessionCookie } });
  assert.equal(potsResponse.status, 200);
  const potsPayload = await potsResponse.json();
  assert.equal(potsPayload.pots[0].fixedContribution, "10000000");
});

test("session cookies are server-issued and reject forged tokens", async t => {
  const { url } = await startTestServer(t);
  const forgedToken = "a".repeat(128);
  const forgedCookie = `${COOKIE_NAME}=${forgedToken}`;
  const session = await fetch(`${url}/api/me`, { headers: { Cookie: forgedCookie } });
  assert.equal(session.status, 401);

  const wallet = StellarSdk.Keypair.random();
  const challenge = await requestChallenge(url, wallet.publicKey(), jsonHeaders({ Cookie: forgedCookie }));
  assert.equal(challenge.status, 200);
  assert.notEqual(cookiePair(challenge, COOKIE_NAME), forgedCookie);
});

test("standard SEP-10 challenge and token endpoint preserves one-time-use", async t => {
  const { url, store, serverKeypair } = await startTestServer(t, undefined, {
    accountLoader:async () => {
      const error = new Error("Account not found.");
      error.response = { status:404 };
      throw error;
    }
  });
  const wallet = StellarSdk.Keypair.random();

  const options = await fetch(`${url}/api/auth`, { method:"OPTIONS" });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get("access-control-Allow-origin"), "*");

  const challengeResponse = await requestSep10Challenge(url, wallet);
  assert.equal(challengeResponse.status, 200);
  assert.equal(challengeResponse.headers.get("access-control-Allow-origin"), "*");
  const challenge = await challengeResponse.json();
  assert.equal(challenge.network_passphrase, TESTNET);

  const signed = signSep10Challenge(wallet, challenge);
  const tokenResponse = await postSep10Transaction(url, signed);
  assert.equal(tokenResponse.status, 200);
  const tokenPayload = await tokenResponse.json();
  assert.equal(typeof tokenPayload.token, "string");
  const [headerSegment, payloadSegment, signatureSegment] = tokenPayload.token.split(".");
  const header = JSON.parse(Buffer.from(headerSegment, "base64url").toString());
  const payload = JSON.parse(Buffer.from(payloadSegment, "base64url").toString());
  assert.equal(header.alg, "EdDSA");
  assert.equal(header.typ, "JWT");
  assert.equal(payload.iss, "https://grouptrustpot.xyz");
  assert.equal(payload.sub, wallet.publicKey());
  assert.equal(tokenPayload.token.includes(serverKeypair.secret()), false);
  const signedPayload = Buffer.from(`${headerSegment}.${payloadSegment}`);
  const signature = Buffer.from(signatureSegment, "base64url");
  const publicKeypair = StellarSdk.Keypair.fromPublicKey(serverKeypair.publicKey());
  assert.equal(publicKeypair.verify(signedPayload, signature), true);
  assert.equal(
    StellarSdk.Keypair.random().verify(signedPayload, signature),
    false
  );

  const hs256Header = Buffer.from(JSON.stringify({ alg:"HS256", typ:"JWT" })).toString("base64url");
  const hs256Payload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const hs256Signature = crypto.createHmac("sha256", serverKeypair.secret())
    .update(`${hs256Header}.${hs256Payload}`)
    .digest("base64url");
  assert.equal(
    publicKeypair.verify(
      Buffer.from(`${hs256Header}.${hs256Payload}`),
      Buffer.from(hs256Signature, "base64url")
    ),
    false
  );

  const replay = await postSep10Transaction(url, signed);
  assert.equal(replay.status, 400);

  const formChallengeResponse = await requestSep10Challenge(url, wallet);
  const formChallenge = await formChallengeResponse.json();
  const formSigned = signSep10Challenge(wallet, formChallenge);
  const formResponse = await postSep10Transaction(
    url,
    formSigned,
    "application/x-www-form-urlencoded"
  );
  assert.equal(formResponse.status, 200);

  const memoChallengeResponse = await requestSep10Challenge(url, wallet, "&memo=123");
  const memoChallenge = await memoChallengeResponse.json();
  const memoSigned = signSep10Challenge(wallet, memoChallenge);
  const memoResponse = await postSep10Transaction(url, memoSigned);
  assert.equal(memoResponse.status, 200);
  const memoToken = await memoResponse.json();
  const memoPayload = JSON.parse(
    Buffer.from(memoToken.token.split(".")[1], "base64url").toString()
  );
  assert.equal(memoPayload.sub, `${wallet.publicKey()}:123`);

  const invalidWallet = StellarSdk.Keypair.random();
  const invalidChallengeResponse = await requestSep10Challenge(url, wallet);
  const invalidChallenge = await invalidChallengeResponse.json();
  const invalidSigned = signSep10Challenge(invalidWallet, invalidChallenge);
  const invalidResponse = await postSep10Transaction(url, invalidSigned);
  assert.equal(invalidResponse.status, 401);

  const expiredChallengeResponse = await requestSep10Challenge(url, wallet);
  const expiredChallenge = await expiredChallengeResponse.json();
  const expiredBody = StellarSdk.TransactionBuilder
    .fromXDR(expiredChallenge.transaction, TESTNET)
    .toEnvelope()
    .v1.tx.toXDR("base64");
  const expiredKey = `${crypto.createHash("sha256").update(expiredBody).digest("hex")}:${wallet.publicKey()}`;
  store.authChallenges.get(expiredKey).expiresAt = Date.now() - 1;
  const expiredSigned = signSep10Challenge(wallet, expiredChallenge);
  const expiredResponse = await postSep10Transaction(url, expiredSigned);
  assert.equal(expiredResponse.status, 400);
});

test("standard SEP-10 verification applies account signer thresholds", async t => {
  const wallet = StellarSdk.Keypair.random();
  const signer = StellarSdk.Keypair.random();
  const accountLoader = async () => ({
    signers:[{ key:signer.publicKey(), weight:10 }],
    thresholds:{ high_threshold:10 }
  });
  const { url } = await startTestServer(t, undefined, { accountLoader });
  const challengeResponse = await requestSep10Challenge(url, wallet);
  const challenge = await challengeResponse.json();
  const signed = signSep10Challenge(signer, challenge);
  const response = await postSep10Transaction(url, signed);
  assert.equal(response.status, 200);

  const lowThresholdServer = await startTestServer(t, undefined, {
    accountLoader:async () => ({
      signers:[{ key:signer.publicKey(), weight:1 }],
      thresholds:{ high_threshold:10 }
    })
  });
  const lowThresholdChallengeResponse = await requestSep10Challenge(lowThresholdServer.url, wallet);
  const lowThresholdChallenge = await lowThresholdChallengeResponse.json();
  const lowThresholdSigned = signSep10Challenge(signer, lowThresholdChallenge);
  const lowThresholdResponse = await postSep10Transaction(
    lowThresholdServer.url,
    lowThresholdSigned
  );
  assert.equal(lowThresholdResponse.status, 401);
});

test("application sessions enforce account signer thresholds", async t => {
  for (const weight of [10, 1]) {
    const wallet = StellarSdk.Keypair.random();
    const signer = StellarSdk.Keypair.random();
    const { url } = await startTestServer(t, undefined, {
      accountLoader:async () => ({
        signers:[{ key:signer.publicKey(), weight }],
        thresholds:{ high_threshold:10 }
      })
    });
    const challengeResponse = await requestChallenge(url, wallet.publicKey());
    const challenge = await challengeResponse.json();
    const transaction = StellarSdk.TransactionBuilder
      .fromXDR(challenge.transaction, TESTNET);
    transaction.sign(signer);
    const response = await fetch(`${url}/api/auth/verify`, {
      method:"POST",
      headers:jsonHeaders({
        Cookie:cookiePair(challengeResponse, COOKIE_NAME)
      }),
      body:JSON.stringify({
        address:wallet.publicKey(),
        signedTransaction:transaction.toXDR()
      })
    });
    assert.equal(response.status, weight === 10 ? 200 : 401);
  }
});

test("SEP-10 sessions are wallet-bound and require logout before switching", async t => {
  const { url, store } = await startTestServer(t);
  const firstWallet = StellarSdk.Keypair.random();
  const secondWallet = StellarSdk.Keypair.random();

  const firstChallengeResponse = await requestChallenge(url, firstWallet.publicKey());
  assert.equal(firstChallengeResponse.status, 200);
  const sessionCookieBeforeAuth = cookiePair(firstChallengeResponse, COOKIE_NAME);
  const secondChallengeResponse = await requestChallenge(url, secondWallet.publicKey(), jsonHeaders({ Cookie: sessionCookieBeforeAuth }));
  assert.equal(secondChallengeResponse.status, 200);
  const firstChallenge = await firstChallengeResponse.json();
  const secondChallenge = await secondChallengeResponse.json();

  const [firstLogin, secondLogin] = await Promise.all([
    verifyWallet(url, firstWallet, firstChallenge, jsonHeaders({ Cookie: sessionCookieBeforeAuth })),
    verifyWallet(url, secondWallet, secondChallenge, jsonHeaders({ Cookie: sessionCookieBeforeAuth }))
  ]);
  assert.deepEqual([firstLogin.status, secondLogin.status].sort(), [200, 409]);
  const firstWon = firstLogin.status === 200;
  const activeWallet = firstWon ? firstWallet : secondWallet;
  const inactiveWallet = firstWon ? secondWallet : firstWallet;
  const loginResponse = firstWon ? firstLogin : secondLogin;
  const sessionCookie = cookiePair(loginResponse, COOKIE_NAME);
  assert.match(sessionCookie, new RegExp(`^${COOKIE_NAME}=[a-f0-9]{128}$`));
  assert.match(loginResponse.headers.getSetCookie().join(";"), /HttpOnly/);
  assert.match(loginResponse.headers.getSetCookie().join(";"), /Secure/);
  assert.equal(store.profiles.has(activeWallet.publicKey()), true);
  assert.equal(store.sessions.size, 1);

  const requestCookies = sessionCookie;
  const inactiveChallenge = firstWon ? secondChallenge : firstChallenge;
  const switchResponse = await verifyWallet(url, inactiveWallet, inactiveChallenge, jsonHeaders({ Cookie: requestCookies }));
  assert.equal(switchResponse.status, 409);
  assert.equal(store.sessions.size, 1);

  const challengeWhileAuthenticated = await requestChallenge(url, inactiveWallet.publicKey(), jsonHeaders({ Cookie: requestCookies }));
  assert.equal(challengeWhileAuthenticated.status, 409);

  const sessionResponse = await fetch(`${url}/api/me`, { headers: { Cookie: requestCookies } });
  assert.equal(sessionResponse.status, 200);
  assert.equal((await sessionResponse.json()).address, activeWallet.publicKey());
});

test("SEP-10 challenges survive serverless instances and are consumed once", async t => {
  const store = createMemoryStore();
  const serverKeypair = StellarSdk.Keypair.random();
  const firstInstance = await startTestServer(t, store, { serverKeypair });
  const secondInstance = await startTestServer(t, store, { serverKeypair });
  const wallet = StellarSdk.Keypair.random();

  const challengeResponse = await requestChallenge(firstInstance.url, wallet.publicKey());
  assert.equal(challengeResponse.status, 200);
  const challenge = await challengeResponse.json();
  const flowCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const transaction = StellarSdk.TransactionBuilder.fromXDR(challenge.transaction, TESTNET);
  transaction.sign(wallet);
  const signedTransaction = transaction.toXDR();
  const headers = jsonHeaders({ Cookie:flowCookie });

  const [firstVerification, concurrentVerification] = await Promise.all([
    fetch(`${secondInstance.url}/api/auth/verify`, {
      method:"POST",
      headers,
      body:JSON.stringify({ address:wallet.publicKey(), signedTransaction })
    }),
    fetch(`${firstInstance.url}/api/auth/verify`, {
      method:"POST",
      headers,
      body:JSON.stringify({ address:wallet.publicKey(), signedTransaction })
    })
  ]);
  const statuses = [firstVerification.status, concurrentVerification.status];
  assert.equal(statuses.filter(status => status === 200).length, 1);
  assert.ok(statuses.every(status => status === 200 || status === 400 || status === 409));
  assert.equal(store.authChallenges.size, 0);
});

test("unauthenticated challenge creation is rate-limited across fresh flow cookies", async t => {
  const { url, store } = await startTestServer(t);
  const wallet = StellarSdk.Keypair.random();

  for (let request = 0; request < 10; request++) {
    const response = await requestChallenge(url, wallet.publicKey());
    assert.equal(response.status, 200);
  }
  const limited = await requestChallenge(url, wallet.publicKey());

  assert.equal(limited.status, 429);
  assert.equal(store.authChallenges.size, 10);
  assert.equal(store.authChallengeRateLimits.size, 1);
});

test("wallet switch requires logout and authenticates the newly selected account", async t => {
  const { url, store } = await startTestServer(t);
  const firstWallet = StellarSdk.Keypair.random();
  const secondWallet = StellarSdk.Keypair.random();
  const challengeResponse = await requestChallenge(url, firstWallet.publicKey());
  const firstChallenge = await challengeResponse.json();
  const flowCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const firstLogin = await verifyWallet(
    url,
    firstWallet,
    firstChallenge,
    jsonHeaders({ Cookie:flowCookie })
  );
  const firstCookie = cookiePair(firstLogin, COOKIE_NAME);

  const logout = await fetch(`${url}/api/auth/logout`, {
    method:"POST",
    headers:jsonHeaders({ Cookie:firstCookie })
  });
  assert.equal(logout.status, 200);
  assert.equal(store.sessions.size, 0);

  const secondChallengeResponse = await requestChallenge(
    url,
    secondWallet.publicKey()
  );
  assert.equal(secondChallengeResponse.status, 200);
  const secondChallenge = await secondChallengeResponse.json();
  const secondLogin = await verifyWallet(
    url,
    secondWallet,
    secondChallenge,
    jsonHeaders({ Cookie:cookiePair(secondChallengeResponse, COOKIE_NAME) })
  );
  assert.equal(secondLogin.status, 200);
  const secondCookie = cookiePair(secondLogin, COOKIE_NAME);
  const session = await fetch(`${url}/api/me`, { headers:{ Cookie:secondCookie } });
  assert.equal((await session.json()).address, secondWallet.publicKey());
  assert.equal(store.sessions.size, 1);
  assert.equal(store.sessions.has(firstCookie.split("=")[1]), false);
});

test("legal acceptance is same-origin, session-bound, affirmative, and logout invalidates it", async t => {
  const { url, store } = await startTestServer(t);
  const wallet = StellarSdk.Keypair.random();
  const challengeResponse = await requestChallenge(url, wallet.publicKey());
  assert.equal(challengeResponse.status, 200);
  const sessionCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const challenge = await challengeResponse.json();
  const login = await verifyWallet(url, wallet, challenge, jsonHeaders({ Cookie: sessionCookie }));
  const cookie = cookiePair(login, COOKIE_NAME);

  const invalidOrigin = await fetch(`${url}/api/legal/accept`, {
    method: "POST",
    headers: jsonHeaders({ Origin: "https://attacker.example", Cookie: cookie }),
    body: JSON.stringify({ potId: "POT-A0000001", termsAccepted: true, riskAccepted: true })
  });
  assert.equal(invalidOrigin.status, 403);

  const unaccepted = await fetch(`${url}/api/legal/accept`, {
    method: "POST",
    headers: jsonHeaders({ Cookie: cookie }),
    body: JSON.stringify({ potId: "POT-A0000001", termsAccepted: true, riskAccepted: false })
  });
  assert.equal(unaccepted.status, 400);
  assert.equal(store.acceptances.length, 0);

  const malformedPotId = await fetch(`${url}/api/legal/accept`, {
    method:"POST",
    headers:jsonHeaders({ Cookie:cookie }),
    body:JSON.stringify({ potId:"invalid-pot", termsAccepted:true, riskAccepted:true })
  });
  assert.equal(malformedPotId.status, 400);

  const accepted = await fetch(`${url}/api/legal/accept`, {
    method: "POST",
    headers: jsonHeaders({ Cookie: cookie }),
    body: JSON.stringify({
      potId: "POT-A0000001",
      termsAccepted: true,
      riskAccepted: true,
      walletAddress: StellarSdk.Keypair.random().publicKey()
    })
  });
  assert.equal(accepted.status, 200);
  assert.equal(store.acceptances[0].walletAddress, wallet.publicKey());
  assert.equal(store.acceptances[0].potId, "POT-A0000001");

  const csrfLogout = await fetch(`${url}/api/auth/logout`, {
    method: "POST",
    headers: jsonHeaders({ Origin: "https://attacker.example", Cookie: cookie })
  });
  assert.equal(csrfLogout.status, 403);

  const logout = await fetch(`${url}/api/auth/logout`, {
    method: "POST",
    headers: jsonHeaders({ Cookie: cookie })
  });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.getSetCookie().join(";"), /Max-Age=0; Secure/);
  assert.equal(store.sessions.size, 0);
  assert.equal((await fetch(`${url}/api/me`, { headers: { Cookie: cookie } })).status, 401);
});

test("JSON API rejects cross-origin, non-JSON, and oversized requests", async t => {
  const { url } = await startTestServer(t);
  const wallet = StellarSdk.Keypair.random();
  const crossOrigin = await requestChallenge(url, wallet.publicKey(), jsonHeaders({ Origin: "https://attacker.example" }));
  assert.equal(crossOrigin.status, 403);

  const nonJson = await fetch(`${url}/api/auth/challenge`, {
    method: "POST",
    headers: { Origin: APP_ORIGIN, "Content-Type": "text/plain" },
    body: JSON.stringify({ address: wallet.publicKey() })
  });
  assert.equal(nonJson.status, 415);

  const tooLarge = await fetch(`${url}/api/auth/challenge`, {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({ address: wallet.publicKey(), padding: "x".repeat(17 * 1024) })
  });
  assert.equal(tooLarge.status, 413);
});

test("authenticated Pot API creates application metadata and rejects invalid Pots", async t => {
  const { url, store } = await startTestServer(t);
  const wallet = StellarSdk.Keypair.random();
  const challengeResponse = await requestChallenge(url, wallet.publicKey());
  const challengeCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const challenge = await challengeResponse.json();
  const login = await verifyWallet(url, wallet, challenge, jsonHeaders({ Cookie: challengeCookie }));
  const cookie = cookiePair(login, COOKIE_NAME);

  const invalid = await fetch(`${url}/api/pots`, {
    method:"POST",
    headers:jsonHeaders({ Cookie:cookie }),
    body:JSON.stringify({ name:"", targetCount:2, contributionAmount:1 })
  });
  assert.equal(invalid.status, 400);

  const invalidPrecision = await fetch(`${url}/api/pots`, {
    method:"POST",
    headers:jsonHeaders({ Cookie:cookie }),
    body:JSON.stringify({ name:"Circle", targetCount:3, contributionAmount:"1.00000001" })
  });
  assert.equal(invalidPrecision.status, 400);

  const created = await fetch(`${url}/api/pots`, {
    method:"POST",
    headers:jsonHeaders({ Cookie:cookie }),
    body:JSON.stringify({
      name:"Circle",
      targetCount:3,
      contributionAmount:1,
      contributionFrequency:"14d"
    })
  });
  assert.equal(created.status, 201);
  const payload = await created.json();
  assert.match(payload.pot.potId, /^POT-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/);
  assert.equal(payload.pot.onChain, false);
  assert.equal(payload.pot.status, "Creation pending");
  assert.equal(payload.pot.contributionFrequency, "14d");

  const invalidFrequency = await fetch(`${url}/api/pots`, {
    method:"POST",
    headers:jsonHeaders({ Cookie:cookie }),
    body:JSON.stringify({
      name:"Circle",
      targetCount:3,
      contributionAmount:1,
      contributionFrequency:"daily"
    })
  });
  assert.equal(invalidFrequency.status, 400);
});

test("authenticated Pot cards hydrate membership and funding from current contract state", async t => {
  const store = createMemoryStore();
  const wallet = StellarSdk.Keypair.random();
  const potId = "POT-A0000001";
  store.pots.set(potId, {
    potId,
    name:"Live card",
    ownerAddress:wallet.publicKey(),
    members:[wallet.publicKey()],
    targetCount:3,
    fixedContribution:"10000000",
    contributionFrequency:"7d",
    onChain:true
  });
  const onChain = {
    pot_id:potId,
    active_count:2,
    target_count:3,
    fixed_contribution:"10000000",
    contribution_count:1,
    lifecycle:{ name:"Collecting" }
  };
  const adapter = {
    async read(method, args, source) {
      assert.equal(method, "get_pot");
      assert.deepEqual(args, [potId]);
      assert.equal(source, wallet.publicKey());
      return onChain;
    }
  };
  const { url } = await startTestServer(t, store, {
    env:{
      GTPOT_STELLAR_NETWORK:"testnet",
      GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org",
      GTPOT_CONTRACT_ID:"CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH"
    },
    adapterFactory:() => adapter
  });
  const challengeResponse = await requestChallenge(url, wallet.publicKey());
  const challenge = await challengeResponse.json();
  const challengeCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const login = await verifyWallet(url, wallet, challenge, jsonHeaders({ Cookie:challengeCookie }));
  const cookie = cookiePair(login, COOKIE_NAME);
  const response = await fetch(`${url}/api/pots`, { headers:{ Cookie:cookie } });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.pots[0].onChainState.active_count, 2);
  assert.equal(payload.pots[0].onChainState.contribution_count, 1);
  assert.equal(payload.pots[0].contributionFrequency, "7d");
});

test("public invitation preview resolves Pot details without an authenticated wallet", async t => {
  const store = createMemoryStore();
  const creator = StellarSdk.Keypair.random();
  const potId = "POT-A0000001";
  store.pots.set(potId, {
    potId,
    name:"Circle",
    ownerAddress:creator.publicKey(),
    targetCount:3,
    fixedContribution:"10000000"
  });
  const adapter = {
    async read(method, args, source) {
      assert.equal(method, "get_pot");
      assert.deepEqual(args, [potId]);
      assert.equal(source, creator.publicKey());
      return {
        pot_id:potId,
        name:"Circle",
        creator:creator.publicKey(),
        curator:creator.publicKey(),
        members:[creator.publicKey()],
        active_count:1,
        target_count:3,
        fixed_contribution:"10000000",
        lifecycle:{ name:"AwaitingMembers" }
      };
    }
  };
  const { url } = await startTestServer(t, store, {
    env:{
      GTPOT_STELLAR_NETWORK:"testnet",
      GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org",
      GTPOT_CONTRACT_ID:"CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH"
    },
    adapterFactory:() => adapter
  });

  const response = await fetch(`${url}/api/pots/${potId}/preview`);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.pot.name, "Circle");
  assert.equal(payload.onChain.active_count, 1);
  assert.equal((await fetch(`${url}/api/pots/${potId}`)).status, 401);
});

test("Pot activity view reflects confirmed application invitations and exit requests", async t => {
  const store = createMemoryStore();
  const creator = StellarSdk.Keypair.random();
  const curator = StellarSdk.Keypair.random();
  const invitee = StellarSdk.Keypair.random();
  const potId = "POT-A0000001";
  store.pots.set(potId, {
    potId,
    name:"Circle",
    ownerAddress:creator.publicKey(),
    members:[creator.publicKey(), curator.publicKey()],
    targetCount:4,
    fixedContribution:"10000000",
    onChain:true
  });
  const records = [
    ["invite-1", "invite_member", [potId, creator.publicKey(), invitee.publicKey()], "SUCCESS"],
    ["revoke-1", "revoke_invitation", [potId, creator.publicKey(), invitee.publicKey()], "SUCCESS"],
    ["invite-2", "invite_member", [potId, creator.publicKey(), invitee.publicKey()], "SUCCESS"],
    ["exit-1", "request_exit", [potId, curator.publicKey()], "SUCCESS"]
  ];
  records.forEach(([id, method, args, status], index) => store.transactions.set(id, {
    id,
    walletAddress:creator.publicKey(),
    potId,
    method,
    status,
    hash:`${index}`.padStart(64, "0"),
    xdr:contractCallXdr(creator.publicKey(), method, args),
    createdAt:new Date(Date.UTC(2026, 0, index + 1)).toISOString()
  }));
  const onChain = {
    pot_id:potId,
    name:"Circle",
    creator:creator.publicKey(),
    curator:curator.publicKey(),
    members:[creator.publicKey(), curator.publicKey()],
    active_count:2,
    target_count:4,
    fixed_contribution:"10000000",
    round:1,
    lifecycle:{ name:"Collecting" }
  };
  const adapter = {
    async read() { return onChain; },
    async hasMemberContributed(potId, round, member) {
      assert.equal(potId, "POT-A0000001");
      assert.equal(round, 1);
      assert.equal(member, creator.publicKey());
      return false;
    }
  };
  const { url } = await startTestServer(t, store, {
    env:{
      GTPOT_STELLAR_NETWORK:"testnet",
      GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org",
      GTPOT_CONTRACT_ID:"CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH"
    },
    adapterFactory:() => adapter
  });
  const challengeResponse = await requestChallenge(url, creator.publicKey());
  const challenge = await challengeResponse.json();
  const challengeCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const login = await verifyWallet(url, creator, challenge, jsonHeaders({ Cookie:challengeCookie }));
  const cookie = cookiePair(login, COOKIE_NAME);
  const response = await fetch(`${url}/api/pots/${potId}`, { headers:{ Cookie:cookie } });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.potActivityState.available, true);
  assert.equal(payload.potActivityState.source, "confirmed_application_transactions");
  assert.deepEqual(payload.potActivityState.invitations, [{
    address:invitee.publicKey(),
    status:"Invited",
    updatedAt:new Date(Date.UTC(2026, 0, 3)).toISOString()
  }]);
  assert.equal(payload.potActivityState.exitRequests[0].address, curator.publicKey());
  assert.equal(payload.potActivityState.exitRequests[0].status, "Requested");
  assert.equal(payload.memberContributionStatus, false);
  assert.equal(payload.recentActivity[0].method, "request_exit");
});

test("join transaction preparation rejects an invitee different from the authenticated wallet", async t => {
  const wallet = StellarSdk.Keypair.random();
  const otherWallet = StellarSdk.Keypair.random();
  const { url } = await startTestServer(t, createMemoryStore(), {
    env:{
      GTPOT_STELLAR_NETWORK:"testnet",
      GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org",
      GTPOT_CONTRACT_ID:"CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH"
    },
    adapterFactory:() => { throw new Error("Adapter must not prepare a mismatched join."); }
  });
  const challengeResponse = await requestChallenge(url, wallet.publicKey());
  const challenge = await challengeResponse.json();
  const challengeCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const login = await verifyWallet(url, wallet, challenge, jsonHeaders({ Cookie:challengeCookie }));
  const cookie = cookiePair(login, COOKIE_NAME);
  const response = await fetch(`${url}/api/contracts/prepare`, {
    method:"POST",
    headers:jsonHeaders({ Cookie:cookie }),
    body:JSON.stringify({
      method:"join_pot",
      args:["POT-A0000001", otherWallet.publicKey()],
      source:otherWallet.publicKey()
    })
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Invalid transaction preparation request/);
});

test("duplicate submitted transactions are rejected", async t => {
  const store = createMemoryStore();
  const wallet = StellarSdk.Keypair.random();
  const account = new StellarSdk.Account(wallet.publicKey(), "1");
  const transaction = new StellarSdk.TransactionBuilder(account, {
    fee:"100",
    networkPassphrase:TESTNET
  })
    .addOperation(StellarSdk.Operation.payment({
      destination:wallet.publicKey(),
      asset:StellarSdk.Asset.native(),
      amount:"1"
    }))
    .setTimeout(60)
    .build();
  const preparedXdr = transaction.toXDR();
  transaction.sign(wallet);
  const { url } = await startTestServer(t, store, {
    env: {
      GTPOT_STELLAR_NETWORK:"testnet",
      GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org",
      GTPOT_CONTRACT_ID:"CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH"
    },
    adapterFactory:() => ({})
  });
  const challengeResponse = await requestChallenge(url, wallet.publicKey());
  const challengeCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const challenge = await challengeResponse.json();
  const login = await verifyWallet(url, wallet, challenge, jsonHeaders({ Cookie: challengeCookie }));
  const cookie = cookiePair(login, COOKIE_NAME);
  await store.recordTransaction({
    id:"tx-record-1",
    walletAddress:wallet.publicKey(),
    potId:"POT-A0000001",
    method:"contribute",
    status:"Submitted",
    hash:"ff".repeat(32),
    xdr:preparedXdr
  });
  const response = await fetch(`${url}/api/contracts/submit`, {
    method:"POST",
    headers:jsonHeaders({ Cookie:cookie }),
    body:JSON.stringify({ id:"tx-record-1", signedXdr:transaction.toXDR() })
  });
  assert.equal(response.status, 409);
});

test("transaction status keeps PENDING and NOT_FOUND unresolved until SUCCESS and Pot readback", async t => {
  const store = createMemoryStore();
  const potId = "POT-A0000001";
  const hash = "ab".repeat(32);
  store.pots.set(potId, {
    potId,
    name:"Circle",
    ownerAddress:"placeholder",
    status:"Creation pending",
    onChain:false
  });
  let observation = { status:"PENDING" };
  const adapter = {
    async getTransaction(value) {
      assert.equal(value, hash);
      return observation;
    },
    async read(method, args) {
      assert.equal(method, "get_pot");
      assert.deepEqual(args, [potId]);
      return { pot_id:potId };
    }
  };
  const { url } = await startTestServer(t, store, {
    env: {
      GTPOT_STELLAR_NETWORK:"testnet",
      GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org",
      GTPOT_CONTRACT_ID:"CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH"
    },
    adapterFactory:() => adapter
  });
  const wallet = StellarSdk.Keypair.random();
  const challengeResponse = await requestChallenge(url, wallet.publicKey());
  const challenge = await challengeResponse.json();
  const challengeCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const login = await verifyWallet(url, wallet, challenge, jsonHeaders({ Cookie:challengeCookie }));
  const cookie = cookiePair(login, COOKIE_NAME);
  store.pots.set(potId, { ...store.pots.get(potId), ownerAddress:wallet.publicKey() });
  store.transactions.set("tx-pending", {
    id:"tx-pending",
    walletAddress:wallet.publicKey(),
    potId,
    method:"create_pot",
    status:"Submitted",
    hash,
    xdr:"prepared-xdr"
  });

  const statusUrl = `${url}/api/contracts/transactions/tx-pending`;
  const pending = await fetch(statusUrl, { headers:{ Cookie:cookie } });
  assert.equal((await pending.json()).status, "PENDING");
  assert.equal(store.transactions.get("tx-pending").hash, hash);

  observation = { status:"NOT_FOUND" };
  const notFound = await fetch(statusUrl, { headers:{ Cookie:cookie } });
  const unresolved = await notFound.json();
  assert.equal(unresolved.status, "UNRESOLVED");
  assert.equal(unresolved.chainStatus, "NOT_FOUND");
  assert.equal(unresolved.hash, hash);
  assert.equal(store.transactions.get("tx-pending").status, "Submitted");

  observation = { status:"SUCCESS" };
  const success = await fetch(statusUrl, { headers:{ Cookie:cookie } });
  const confirmed = await success.json();
  assert.equal(confirmed.status, "SUCCESS");
  assert.equal(confirmed.potStateVerified, true);
  assert.equal(confirmed.hash, hash);
  assert.equal(store.transactions.get("tx-pending").status, "SUCCESS");
  assert.equal(store.pots.get(potId).onChain, true);
});

test("confirmed round start synchronizes Pot state and anchors its display schedule", async t => {
  const store = createMemoryStore();
  const potId = "POT-A0000001";
  const hash = "de".repeat(32);
  const wallet = StellarSdk.Keypair.random();
  store.pots.set(potId, {
    potId,
    name:"Circle",
    ownerAddress:wallet.publicKey(),
    members:[wallet.publicKey()],
    status:"Awaiting members",
    targetCount:4,
    fixedContribution:10000000,
    contributionFrequency:"14d",
    onChain:false
  });
  const adapter = {
    async getTransaction() {
      return { status:"SUCCESS", createdAt:Date.UTC(2026, 11, 24, 12, 0, 0) };
    },
    async read(method, args) {
      assert.equal(method, "get_pot");
      assert.deepEqual(args, [potId]);
      return {
        pot_id:potId,
        name:"Circle",
        members:[wallet.publicKey(), StellarSdk.Keypair.random().publicKey()],
        target_count:4,
        fixed_contribution:10000000,
        round:1,
        lifecycle:{ name:"Collecting" }
      };
    }
  };
  const { url } = await startTestServer(t, store, {
    env:{
      GTPOT_STELLAR_NETWORK:"testnet",
      GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org",
      GTPOT_CONTRACT_ID:"CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH"
    },
    adapterFactory:() => adapter
  });
  const challengeResponse = await requestChallenge(url, wallet.publicKey());
  const challenge = await challengeResponse.json();
  const challengeCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const login = await verifyWallet(url, wallet, challenge, jsonHeaders({ Cookie:challengeCookie }));
  const cookie = cookiePair(login, COOKIE_NAME);
  store.transactions.set("tx-join", {
    id:"tx-join",
    walletAddress:wallet.publicKey(),
    potId,
    method:"start_round",
    status:"Submitted",
    hash,
    xdr:"prepared-xdr"
  });
  const response = await fetch(`${url}/api/contracts/transactions/tx-join`, {
    headers:{ Cookie:cookie }
  });
  const result = await response.json();
  assert.equal(result.status, "SUCCESS");
  assert.equal(result.potStateVerified, true);
  const synced = store.pots.get(potId);
  assert.equal(synced.onChain, true);
  assert.equal(synced.status, "Round active");
  assert.equal(synced.members.length, 2);
  assert.equal(synced.targetCount, 4);
  assert.equal(synced.scheduleAnchorRound, 1);
  assert.equal(synced.scheduleAnchorAt, "2026-12-24T12:00:00.000Z");
  assert.equal(synced.fixedContribution, 10000000);
});

test("temporary RPC failures remain unresolved and later FAILED is reported as terminal", async t => {
  const store = createMemoryStore();
  const hash = "cd".repeat(32);
  let call = 0;
  const adapter = {
    async getTransaction() {
      call++;
      if (call === 1) throw new Error("temporary RPC timeout");
      if (call === 2) return { status:"PENDING" };
      return {
        status:"FAILED",
        resultXdr:{
          result:() => ({ switch:() => ({ name:"txFailed" }) })
        }
      };
    }
  };
  const { url } = await startTestServer(t, store, {
    env: {
      GTPOT_STELLAR_NETWORK:"testnet",
      GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org",
      GTPOT_CONTRACT_ID:"CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH"
    },
    adapterFactory:() => adapter
  });
  const wallet = StellarSdk.Keypair.random();
  const challengeResponse = await requestChallenge(url, wallet.publicKey());
  const challenge = await challengeResponse.json();
  const challengeCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const login = await verifyWallet(url, wallet, challenge, jsonHeaders({ Cookie:challengeCookie }));
  const cookie = cookiePair(login, COOKIE_NAME);
  store.transactions.set("tx-failed", {
    id:"tx-failed",
    walletAddress:wallet.publicKey(),
    potId:null,
    method:"contribute",
    status:"Submitted",
    hash,
    xdr:"prepared-xdr"
  });

  const statusUrl = `${url}/api/contracts/transactions/tx-failed`;
  const temporary = await fetch(statusUrl, { headers:{ Cookie:cookie } });
  assert.equal((await temporary.json()).status, "UNRESOLVED");
  assert.equal(store.transactions.get("tx-failed").hash, hash);
  const pending = await fetch(statusUrl, { headers:{ Cookie:cookie } });
  assert.equal((await pending.json()).status, "PENDING");
  const failed = await fetch(statusUrl, { headers:{ Cookie:cookie } });
  const result = await failed.json();
  assert.equal(result.status, "FAILED");
  assert.match(result.failureReason, /txFailed/);
  assert.equal(store.transactions.get("tx-failed").status, "FAILED");
});

test("submission hash is persisted before send and repeat submission does not resend", async t => {
  const store = createMemoryStore();
  const wallet = StellarSdk.Keypair.random();
  const account = new StellarSdk.Account(wallet.publicKey(), "1");
  const prepared = new StellarSdk.TransactionBuilder(account, {
    fee:"100",
    networkPassphrase:TESTNET
  })
    .addOperation(StellarSdk.Operation.payment({
      destination:wallet.publicKey(),
      asset:StellarSdk.Asset.native(),
      amount:"1"
    }))
    .setTimeout(60)
    .build();
  const preparedXdr = prepared.toXDR();
  prepared.sign(wallet);
  const signedXdr = prepared.toXDR();
  const hash = Buffer.from(prepared.hash()).toString("hex");
  store.transactions.set("tx-submit", {
    id:"tx-submit",
    walletAddress:wallet.publicKey(),
    potId:"POT-A0000001",
    method:"create_pot",
    status:"Prepared",
    hash:null,
    xdr:preparedXdr
  });
  let sends = 0;
  const adapter = {
    async send() {
      sends++;
      assert.equal(store.transactions.get("tx-submit").hash, hash);
      return { status:"PENDING", hash };
    }
  };
  const { url } = await startTestServer(t, store, {
    env: {
      GTPOT_STELLAR_NETWORK:"testnet",
      GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org",
      GTPOT_CONTRACT_ID:"CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH"
    },
    adapterFactory:() => adapter
  });
  const challengeResponse = await requestChallenge(url, wallet.publicKey());
  const challenge = await challengeResponse.json();
  const challengeCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const login = await verifyWallet(url, wallet, challenge, jsonHeaders({ Cookie:challengeCookie }));
  const cookie = cookiePair(login, COOKIE_NAME);

  const post = () => fetch(`${url}/api/contracts/submit`, {
    method:"POST",
    headers:jsonHeaders({ Cookie:cookie }),
    body:JSON.stringify({ id:"tx-submit", signedXdr, potId:"POT-A0000001" })
  });
  const first = await post();
  assert.equal(first.status, 202);
  assert.equal((await first.json()).hash, hash);
  const repeat = await post();
  const repeated = await repeat.json();
  assert.equal(repeat.status, 200);
  assert.equal(repeated.alreadySubmitted, true);
  assert.equal(repeated.hash, hash);
  assert.equal(sends, 1);
});

test("pot read distinguishes a missing on-chain key from saved application metadata", async t => {
  const store = createMemoryStore();
  const potId = "POT-A0000001";
  const wallet = StellarSdk.Keypair.random();
  store.pots.set(potId, {
    potId,
    name:"Metadata only",
    ownerAddress:wallet.publicKey(),
    fixedContribution:10000000,
    onChain:false
  });
  let configuredContract;
  const { url } = await startTestServer(t, store, {
    env: {
      GTPOT_STELLAR_NETWORK:"testnet",
      GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org",
      GTPOT_CONTRACT_ID:"CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH"
    },
    adapterFactory:config => {
      configuredContract = config.contractId;
      return {
        async read(method, args) {
          assert.equal(method, "get_pot");
          assert.deepEqual(args, [potId]);
          throw new Error("HostError: Error(Storage, MissingValue)");
        }
      };
    }
  });
  const challengeResponse = await requestChallenge(url, wallet.publicKey());
  const challenge = await challengeResponse.json();
  const challengeCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const login = await verifyWallet(url, wallet, challenge, jsonHeaders({ Cookie:challengeCookie }));
  const cookie = cookiePair(login, COOKIE_NAME);
  const response = await fetch(`${url}/api/pots/${potId}`, { headers:{ Cookie:cookie } });
  const result = await response.json();

  assert.equal(configuredContract, "CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH");
  assert.equal(response.status, 404);
  assert.equal(result.status, "Pot not found on Stellar Testnet");
  assert.equal(result.onChain, null);
  assert.match(result.error, /application metadata is not proof/);
  assert.equal(result.contractError, "HostError: Error(Storage, MissingValue)");
  assert.equal(store.pots.get(potId).onChain, false);
});

test("pot API de-duplicates one Pot ID without merging same-name pots", async t => {
  const store = createMemoryStore();
  const wallet = StellarSdk.Keypair.random();
  const first = { potId:"POT-A0000001", name:"Circle", ownerAddress:wallet.publicKey(), onChain:false };
  const verified = { ...first, onChain:true };
  const second = { potId:"POT-A0000002", name:"Circle", ownerAddress:wallet.publicKey(), onChain:true };
  store.listPots = async () => [first, verified, second];
  const { url } = await startTestServer(t, store);
  const challengeResponse = await requestChallenge(url, wallet.publicKey());
  const challenge = await challengeResponse.json();
  const challengeCookie = cookiePair(challengeResponse, COOKIE_NAME);
  const login = await verifyWallet(url, wallet, challenge, jsonHeaders({ Cookie:challengeCookie }));
  const cookie = cookiePair(login, COOKIE_NAME);

  const response = await fetch(`${url}/api/pots`, { headers:{ Cookie:cookie } });
  const { pots } = await response.json();
  assert.equal(pots.length, 2);
  assert.equal(pots[0].onChain, true);
  assert.deepEqual(pots.map(pot => pot.potId), ["POT-A0000001","POT-A0000002"]);
});

test("production configuration fails closed without required secrets and persistence", () => {
  const base = {
    NODE_ENV: "production",
    PORT: "8080",
    GTPOT_AUTH_DOMAIN: AUTH_DOMAIN,
    GTPOT_APP_ORIGIN: APP_ORIGIN
  };
  assert.throws(() => getRuntimeConfig(base, true), /GTPOT_SEP10_SIGNING_KEY/);
  assert.throws(() => getRuntimeConfig({ ...base, GTPOT_SEP10_SIGNING_KEY: "configured" }, false), /Supabase/);
  assert.throws(() => getRuntimeConfig({
    ...base,
    GTPOT_SEP10_SIGNING_KEY: "configured",
    GTPOT_AUTH_DOMAIN: "not_a_valid_hostname"
  }, true), /GTPOT_AUTH_DOMAIN/);

  const config = getRuntimeConfig({
    ...base,
    GTPOT_SEP10_SIGNING_KEY: "configured"
  }, true);
  assert.equal(config.production, true);
  assert.equal(config.sessionCookieName, COOKIE_NAME);
  assert.equal(config.host, "0.0.0.0");
});
