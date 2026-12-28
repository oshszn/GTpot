const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const test = require("node:test");
const StellarSdk = require("@stellar/stellar-sdk");
const { buildVercelOutput, createStellarToml } = require("../build-vercel");
const { createVercelHandler } = require("../api");
const { createServer } = require("../server");

const APP_ORIGIN = "https://grouptrustpot.xyz";
const AUTH_DOMAIN = "grouptrustpot.xyz";
const TESTNET = StellarSdk.Networks.TESTNET;
const SESSION_COOKIE = "__Host-gtpot_session";

function createResponse() {
  let resolveResponse;
  const completed = new Promise(resolve => { resolveResponse = resolve; });
  const response = {
    headers:{},
    setHeader(name, value) { this.headers[name] = value; },
    writeHead(statusCode, headers = {}) {
      this.statusCode = statusCode;
      Object.assign(this.headers, headers);
    },
    end(body) {
      this.body = body;
      resolveResponse();
    }
  };
  return { response, completed };
}

async function invokeVercelRequest(handler, method, path, { body, cookie } = {}) {
  const target = new URL(path, "http://gtpot.test");
  const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  const routedPath = target.pathname.replace(/^\/api(?=\/|$)/, "") || "/";
  const query = target.search;
  request.method = method;
  request.url = `/api/index?__gtpot_route=${encodeURIComponent(routedPath)}${query ? `&${query.slice(1)}` : ""}`;
  request.headers = {
    origin:APP_ORIGIN,
    "content-type":"application/json",
    "x-vercel-forwarded-for":"127.0.0.1",
    ...(cookie ? { cookie } : {})
  };
  request.socket = { remoteAddress:"127.0.0.1" };
  const { response, completed } = createResponse();
  await handler(request, response);
  await completed;
  return response;
}

function createTestStore() {
  const challenges = new Map();
  const sessions = new Map();
  return {
    async consumeAuthChallengeRateLimit() { return true; },
    async createAuthChallenge(flowToken, address, transaction, expiresAt) {
      challenges.set(`${flowToken}:${address}`, { transaction, expiresAt });
    },
    async consumeAuthChallenge(flowToken, address) {
      const key = `${flowToken}:${address}`;
      const challenge = challenges.get(key) || null;
      challenges.delete(key);
      return challenge;
    },
    async getSessionAddress(token) { return sessions.get(token) || null; },
    async getOrCreateProfile(address) { return { address }; },
    async getProfile(address) { return { address }; },
    async createSession(address, _ttlMs, token) {
      sessions.set(token, address);
      return token;
    },
    async getIndexerCheckpoint() { return null; },
    async getPot() { return null; }
  };
}

test("Vercel handler preserves request and response data while delegating", async () => {
  const server = new EventEmitter();
  let observed;
  server.on("request", (req, res) => {
    observed = [req, res];
    res.writeHead(422, { "Content-Type":"application/json", "X-App-Response":"preserved" });
    res.end(JSON.stringify({ error:"Invalid transaction preparation request" }));
  });
  const handler = createVercelHandler(() => server);
  const request = {
    method:"POST",
    url:"/api/index?__gtpot_route=%2Fcontracts%2Fprepare&mode=test",
    headers:{
      "content-type":"application/json",
      "x-request-id":"preserved"
    },
    body:JSON.stringify({ method:"unsupported", args:[] })
  };
  const { response, completed } = createResponse();

  await handler(request, response);
  await completed;

  assert.deepEqual(observed, [request, response]);
  assert.equal(request.method, "POST");
  assert.equal(request.url, "/api/contracts/prepare?mode=test");
  assert.deepEqual(request.headers, {
    "content-type":"application/json",
    "x-request-id":"preserved"
  });
  assert.equal(request.body, JSON.stringify({ method:"unsupported", args:[] }));
  assert.equal(response.statusCode, 422);
  assert.equal(response.headers["Content-Type"], "application/json");
  assert.equal(response.headers["X-App-Response"], "preserved");
  assert.deepEqual(JSON.parse(response.body), {
    error:"Invalid transaction preparation request"
  });
});

test("Vercel sends API paths to one handler without capturing pages or assets", () => {
  const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "vercel.json"), "utf8"));
  const apiRewrite = config.rewrites[0];
  const pageRewrite = config.rewrites[1];

  assert.equal(apiRewrite.source, "/api/:path*");
  assert.equal(
    apiRewrite.destination,
    "/api/index?__gtpot_route=/:path*"
  );
  assert.equal(pageRewrite.destination, "/index.html");
  assert.equal(
    pageRewrite.source,
    "/:path((?!api/|\\.well-known/|.*\\.[^/]+$).*)"
  );
  assert.equal("routes" in config, false);
  assert.equal("functions" in config, false);
});

test("Vercel adapter reaches nested, dynamic, authenticated, and unknown application routes", async () => {
  const store = createTestStore();
  const serverKeypair = StellarSdk.Keypair.random();
  const accountLoader = async () => {
    const error = new Error("Account not found.");
    error.response = { status:404 };
    throw error;
  };
  const env = {
    NODE_ENV:"production",
    VERCEL:"1",
    GTPOT_APP_ORIGIN:APP_ORIGIN,
    GTPOT_AUTH_DOMAIN:AUTH_DOMAIN,
    GTPOT_SEP10_SIGNING_KEY:"test"
  };
  const handler = createVercelHandler(() => createServer({
    serverless:true,
    env,
    hasPersistentStore:true,
    store,
    serverKeypair,
    accountLoader
  }));

  const health = await invokeVercelRequest(handler, "GET", "/api/health");
  assert.equal(health.statusCode, 200);
  assert.deepEqual(JSON.parse(health.body), { status:"ok" });

  const contractConfig = await invokeVercelRequest(
    handler,
    "GET",
    "/api/contracts/config?source=vercel-test"
  );
  assert.equal(contractConfig.statusCode, 200);
  assert.equal(JSON.parse(contractConfig.body).networkId, "testnet");

  const indexerStatus = await invokeVercelRequest(handler, "GET", "/api/indexer/status");
  assert.equal(indexerStatus.statusCode, 200);
  assert.equal(JSON.parse(indexerStatus.body).status, "Checkpointed");

  const preview = await invokeVercelRequest(
    handler,
    "GET",
    "/api/pots/POT-01234567/preview"
  );
  assert.equal(preview.statusCode, 404);
  assert.match(JSON.parse(preview.body).error, /Pot link could not be resolved/);

  const challengeWallet = StellarSdk.Keypair.random();
  const challenge = await invokeVercelRequest(handler, "POST", "/api/auth/challenge", {
    body:{ address:challengeWallet.publicKey() }
  });
  assert.equal(challenge.statusCode, 200);
  const challengePayload = JSON.parse(challenge.body);
  assert.equal(challengePayload.networkPassphrase, TESTNET);
  const flowCookie = challenge.headers["Set-Cookie"].split(";")[0];
  const signedChallenge = StellarSdk.TransactionBuilder
    .fromXDR(challengePayload.transaction, TESTNET);
  signedChallenge.sign(challengeWallet);
  const verified = await invokeVercelRequest(handler, "POST", "/api/auth/verify", {
    cookie:flowCookie,
    body:{
      address:challengeWallet.publicKey(),
      signedTransaction:signedChallenge.toXDR()
    }
  });
  assert.equal(verified.statusCode, 200);
  assert.equal(JSON.parse(verified.body).address, challengeWallet.publicKey());
  const sessionCookie = verified.headers["Set-Cookie"].split(";")[0];

  const session = await invokeVercelRequest(handler, "GET", "/api/me", {
    cookie:sessionCookie
  });
  assert.equal(session.statusCode, 200);
  assert.equal(JSON.parse(session.body).authenticated, true);

  const prepared = await invokeVercelRequest(handler, "POST", "/api/contracts/prepare", {
    cookie:sessionCookie,
    body:{ method:"unsupported_method", args:[] }
  });
  assert.equal(prepared.statusCode, 400);
  assert.match(JSON.parse(prepared.body).error, /Unsupported contract method/);

  const unknown = await invokeVercelRequest(handler, "GET", "/api/not-a-real-route/deep");
  assert.equal(unknown.statusCode, 404);
  assert.deepEqual(JSON.parse(unknown.body), { error:"API route not found." });
});

test("Vercel handler starts without PORT and dispatches rewritten nested routes", async () => {
  const env = {
    NODE_ENV:"production",
    VERCEL:"1",
    GTPOT_APP_ORIGIN:"https://grouptrustpot.xyz",
    GTPOT_AUTH_DOMAIN:"grouptrustpot.xyz",
    GTPOT_SEP10_SIGNING_KEY:"test"
  };
  assert.equal(Object.hasOwn(env, "PORT"), false);

  const handler = createVercelHandler(() => createServer({
    serverless:true,
    env,
    hasPersistentStore:true,
    serverKeypair:StellarSdk.Keypair.random(),
    store:{}
  }));
  let resolveResponse;
  const completed = new Promise(resolve => { resolveResponse = resolve; });
  const response = {
    headers:{},
    setHeader(name, value) { this.headers[name] = value; },
    writeHead(statusCode, headers = {}) {
      this.statusCode = statusCode;
      Object.assign(this.headers, headers);
    },
    end(body) {
      this.body = body;
      resolveResponse();
    }
  };

  handler({
    method:"GET",
    url:"/api/index?__gtpot_route=%2Fcontracts%2Fconfig",
    headers:{},
    socket:{ remoteAddress:"127.0.0.1" }
  }, response);
  await completed;

  assert.equal(response.statusCode, 200);
  const config = JSON.parse(response.body);
  assert.equal(config.networkId, "testnet");
  assert.equal(config.passphrase, "Test SDF Network ; September 2015");
  assert.equal(config.contractId, null);
});

test("Vercel static responses retain the existing production security headers", () => {
  const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "vercel.json"), "utf8"));
  const globalRule = config.headers.find(rule => rule.source === "/:path*");
  const headers = Object.fromEntries(globalRule.headers.map(({ key, value }) => [key, value]));

  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.equal(headers["X-Frame-Options"], "DENY");
  assert.equal(headers["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.equal(headers["Permissions-Policy"], "camera=(), microphone=(), geolocation=()");
  assert.equal(headers["Strict-Transport-Security"], "max-age=31536000");
});

test("Vercel output contains only approved public files and allowed assets", t => {
  const sourceRoot = path.resolve(__dirname, "..");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gtpot-vercel-build-"));
  t.after(() => fs.rmSync(root, { recursive:true, force:true }));

  for (const file of ["index.html", "styles.css", "pot-utils.js", "app.js", "wallet-kit.bundle.js", "pot.md"]) {
    fs.copyFileSync(path.join(sourceRoot, file), path.join(root, file));
  }
  fs.cpSync(path.join(sourceRoot, "assets"), path.join(root, "assets"), { recursive:true });
  fs.cpSync(path.join(sourceRoot, "uploads"), path.join(root, "uploads"), { recursive:true });
  fs.mkdirSync(path.join(root, "private"), { recursive:true });
  fs.writeFileSync(path.join(root, "server.js"), "private server implementation");
  fs.writeFileSync(path.join(root, ".env.local"), "secret=not-for-public-output");
  fs.writeFileSync(path.join(root, "private", "backup.json"), "{}");
  fs.writeFileSync(path.join(root, "assets", "ignored.txt"), "not public");

  buildVercelOutput(root, {});

  const output = path.join(root, "dist");
  for (const file of ["index.html", "styles.css", "app.js", "wallet-kit.bundle.js", "pot.md"]) {
    assert.equal(fs.existsSync(path.join(output, file)), true, file);
  }
  assert.equal(fs.existsSync(path.join(output, "server.js")), false);
  assert.equal(fs.existsSync(path.join(output, ".env.local")), false);
  assert.equal(fs.existsSync(path.join(output, "private")), false);
  assert.equal(fs.existsSync(path.join(output, "assets", "ignored.txt")), false);
  assert.equal(fs.existsSync(path.join(output, ".well-known", "stellar.toml")), false);
});

test("production build refuses to omit the production SEP-10 key", () => {
  assert.throws(
    () => createStellarToml({ VERCEL_ENV:"production" }),
    /GTPOT_SEP10_SIGNING_KEY/
  );
});

test("Stellar domain metadata publishes only the public key derived from the configured secret", () => {
  const keypair = StellarSdk.Keypair.random();
  const secret = keypair.secret();
  const toml = createStellarToml({
    GTPOT_SEP10_SIGNING_KEY:secret,
    GTPOT_AUTH_DOMAIN:"grouptrustpot.xyz",
    GTPOT_STELLAR_NETWORK:"testnet"
  });

  assert.match(toml, new RegExp(`^SIGNING_KEY = "${keypair.publicKey()}"$`, "m"));
  assert.match(toml, /NETWORK_PASSPHRASE = "Test SDF Network ; September 2015"/);
  assert.match(toml, /^WEB_AUTH_ENDPOINT = "https:\/\/grouptrustpot\.xyz\/api\/auth"$/m);
  assert.equal(toml.includes(secret), false);
});
