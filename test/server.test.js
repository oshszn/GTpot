const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const path = require("node:path");
const StellarSdk = require("@stellar/stellar-sdk");
const { createServer, getRuntimeConfig, resolvePublicFile } = require("../server");

const APP_ORIGIN = "https://grouptrustpot.xyz";
const AUTH_DOMAIN = "grouptrustpot.xyz";
const COOKIE_NAME = "__Host-gtpot_session";
const TESTNET = StellarSdk.Networks.TESTNET;

function createMemoryStore() {
  const profiles = new Map();
  const sessions = new Map();
  const acceptances = [];
  return {
    profiles,
    sessions,
    acceptances,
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
    async deleteSession(token) {
      sessions.delete(token);
    },
    async recordLegalAcceptance(record) {
      acceptances.push(record);
      return record;
    }
  };
}

async function startTestServer(t, store = createMemoryStore()) {
  const server = createServer({
    store,
    serverKeypair: StellarSdk.Keypair.random(),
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
    url: `http://127.0.0.1:${server.address().port}`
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

function cookiePair(response, name) {
  const setCookies = response.headers.getSetCookie();
  const value = setCookies.find(cookie => cookie.startsWith(`${name}=`));
  assert.ok(value, `Expected ${name} cookie`);
  return value.split(";")[0];
}

test("public server only serves frontend files and known public assets", async t => {
  const { url } = await startTestServer(t);
  const page = await fetch(`${url}/`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
  assert.equal(page.headers.get("x-frame-options"), "DENY");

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
    body: JSON.stringify({ potId: "pot-1", termsAccepted: true, riskAccepted: true })
  });
  assert.equal(invalidOrigin.status, 403);

  const unaccepted = await fetch(`${url}/api/legal/accept`, {
    method: "POST",
    headers: jsonHeaders({ Cookie: cookie }),
    body: JSON.stringify({ potId: "pot-1", termsAccepted: true, riskAccepted: false })
  });
  assert.equal(unaccepted.status, 400);
  assert.equal(store.acceptances.length, 0);

  const accepted = await fetch(`${url}/api/legal/accept`, {
    method: "POST",
    headers: jsonHeaders({ Cookie: cookie }),
    body: JSON.stringify({
      potId: "pot-1",
      termsAccepted: true,
      riskAccepted: true,
      walletAddress: StellarSdk.Keypair.random().publicKey()
    })
  });
  assert.equal(accepted.status, 200);
  assert.equal(store.acceptances[0].walletAddress, wallet.publicKey());
  assert.equal(store.acceptances[0].potId, "pot-1");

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
