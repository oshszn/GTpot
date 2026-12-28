const http = require("http");
const fs = require("fs");
const path = require("path");
const net = require("node:net");
const crypto = require("node:crypto");
require("dotenv").config({ path: path.join(__dirname, ".env.local") });
let StellarSdk;
const store = require("./storage");
const supabaseStore = require("./storage-supabase");
const { getContractConfig } = require("./contract-config");
const { SorobanAdapter } = require("./soroban-adapter");
const { SorobanIndexer } = require("./soroban-indexer");
const { NotificationService } = require("./notifications");
const { uniquePotRecords, isContributionFrequency } = require("./pot-utils");

const root = __dirname;
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
};

const TESTNET = "Test SDF Network ; September 2015";
const signingKeyFile = path.join(root, ".gtpot-sep10-dev-key");
const MAX_JSON_BODY_BYTES = 16 * 1024;

function getRuntimeConfig(env = process.env, hasPersistentStore = supabaseStore.isConfigured, options = {}) {
  const production = env.NODE_ENV === "production";
  const serverless = options.serverless === true;
  const port = serverless ? null : Number(env.PORT || (production ? 0 : 4173));
  if (!serverless && (!Number.isInteger(port) || port < (production ? 1 : 0) || port > 65535)) {
    throw new Error("PORT must be a valid TCP port.");
  }

  let appOrigin = null;
  if (env.GTPOT_APP_ORIGIN) {
    let parsedOrigin;
    try { parsedOrigin = new URL(env.GTPOT_APP_ORIGIN); }
    catch (_) { throw new Error("GTPOT_APP_ORIGIN must be a valid origin."); }
    if (parsedOrigin.origin !== env.GTPOT_APP_ORIGIN.replace(/\/$/, "") ||
        parsedOrigin.pathname !== "/" || parsedOrigin.search || parsedOrigin.hash) {
      throw new Error("GTPOT_APP_ORIGIN must not include a path, query, or fragment.");
    }
    appOrigin = parsedOrigin.origin;
  }

  const authDomain = env.GTPOT_AUTH_DOMAIN || (production ? "" : "grouptrustpot.xyz");
  if (production) {
    if (!env.GTPOT_SEP10_SIGNING_KEY) throw new Error("GTPOT_SEP10_SIGNING_KEY is required in production.");
    const domainLabel = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
    const validAuthDomain = authDomain.length <= 253 &&
      new RegExp(`^${domainLabel}(?:\\.${domainLabel})+$`, "i").test(authDomain);
    if (!validAuthDomain) throw new Error("GTPOT_AUTH_DOMAIN must be a valid hostname in production.");
    if (!appOrigin || !appOrigin.startsWith("https://")) throw new Error("GTPOT_APP_ORIGIN must be an HTTPS origin in production.");
    if (!hasPersistentStore) throw new Error("Valid Supabase production configuration is required.");
  }

  return {
    production,
    serverless,
    port,
    host: serverless ? null : env.HOST || (production ? "0.0.0.0" : "127.0.0.1"),
    authDomain,
    appOrigin,
    sessionCookieName: production ? "__Host-gtpot_session" : "gtpot_session"
  };
}

function loadServerKeypair(env = process.env, production = env.NODE_ENV === "production") {
  let secret = env.GTPOT_SEP10_SIGNING_KEY;
  if (!secret && production) throw new Error("GTPOT_SEP10_SIGNING_KEY is required in production.");
  if (!secret && fs.existsSync(signingKeyFile)) secret = fs.readFileSync(signingKeyFile, "utf8").trim();
  if (!secret) {
    secret = StellarSdk.Keypair.random().secret();
    fs.writeFileSync(signingKeyFile, secret, { mode: 0o600 });
  }
  try { return StellarSdk.Keypair.fromSecret(secret); }
  catch (_) { throw new Error("GTPOT_SEP10_SIGNING_KEY is not a valid Stellar secret key"); }
}

function challengeTransactionBody(xdr) {
  const envelope = StellarSdk.TransactionBuilder.fromXDR(xdr, TESTNET).toEnvelope();
  return envelope.v1.tx.toXDR("base64");
}

function transactionBody(xdr, passphrase) {
  const envelope = StellarSdk.TransactionBuilder.fromXDR(xdr, passphrase).toEnvelope();
  return envelope.v1.tx.toXDR("base64");
}

function transactionHash(transaction) {
  return Buffer.from(transaction.hash()).toString("hex");
}

function parseXlmToStroops(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,7})?$/.test(text)) return null;
  const [wholeText, fractionText = ""] = text.split(".");
  const stroops = (BigInt(wholeText) * 10_000_000n) +
    BigInt(fractionText.padEnd(7, "0") || "0");
  if (stroops > 9_223_372_036_854_775_807n) return null;
  return stroops.toString();
}

function decodeContractCall(xdr, passphrase) {
  if (typeof xdr !== "string" || !xdr) throw new Error("Prepared transaction XDR is missing.");
  const transaction = StellarSdk.TransactionBuilder.fromXDR(xdr, passphrase);
  const operation = transaction.operations.find(item => item.type === "invokeHostFunction");
  const call = operation?.func?.invokeContract ||
    operation?.body?.invokeHostFunctionOp?.hostFunction?.invokeContract;
  if (!call) throw new Error("Prepared transaction does not contain a contract invocation.");
  return {
    method:call.functionName.toString(),
    args:call.args.map(value => String(StellarSdk.scValToNative(value)))
  };
}

function derivePotActivityState(transactions, onChain, potId, passphrase) {
  const members = new Set(Array.isArray(onChain.members) ? onChain.members : []);
  const latestByInvitee = new Map();
  const latestExitRequestByMember = new Map();
  const ordered = [...transactions].sort((left, right) =>
    String(left.createdAt || left.created_at || "").localeCompare(
      String(right.createdAt || right.created_at || "")));
  for (const transaction of ordered) {
    if (!["invite_member", "revoke_invitation", "request_exit", "approve_exit"].includes(transaction.method)) continue;
    const status = String(transaction.status || "").toUpperCase();
    if (status === "FAILED" || (status === "PREPARED" && !transaction.hash)) continue;
    if (status !== "SUCCESS" && !["SUBMITTING", "SUBMITTED", "PENDING", "UNRESOLVED"].includes(status)) continue;
    const call = decodeContractCall(transaction.xdr, passphrase);
    if (call.method !== transaction.method || call.args[0] !== potId) {
      throw new Error("Invitation transaction details could not be verified.");
    }
    const invitationAction = ["invite_member", "revoke_invitation"].includes(transaction.method);
    const member = invitationAction
      ? call.args[2]
      : transaction.method === "request_exit" ? call.args[1] : call.args[2];
    if (!StellarSdk.StrKey.isValidEd25519PublicKey(member)) {
      throw new Error("Pot action transaction details could not be verified.");
    }
    if (!invitationAction) {
      latestExitRequestByMember.set(member, {
        address:member,
        status:transaction.method === "request_exit"
          ? status === "SUCCESS" ? "Requested" : "Exit request pending"
          : status === "SUCCESS" ? "Approved" : "Exit approval pending",
        updatedAt:transaction.updatedAt || transaction.updated_at || transaction.createdAt || null
      });
      continue;
    }
    if (members.has(member)) {
      latestByInvitee.delete(member);
      continue;
    }
    const confirmed = status === "SUCCESS";
    const invitationStatus = transaction.method === "invite_member"
      ? confirmed ? "Invited" : "Invitation pending"
      : confirmed ? "Revoked" : "Revocation pending";
    latestByInvitee.set(member, {
      address:member,
      status:invitationStatus,
      updatedAt:transaction.updatedAt || transaction.updated_at || transaction.createdAt || null
    });
  }
  return {
    available:true,
    source:"confirmed_application_transactions",
    invitations:[...latestByInvitee.values()].sort((left, right) => left.address.localeCompare(right.address)),
    exitRequests:[...latestExitRequestByMember.values()]
      .filter(request => members.has(request.address) && request.status !== "Approved")
      .sort((left, right) => left.address.localeCompare(right.address))
  };
}

function isMissingPotStorage(error) {
  return /HostError: Error\(Storage, MissingValue\)/.test(String(error?.message || error));
}

function lifecycleStatus(onChain) {
  const lifecycle = typeof onChain?.lifecycle === "object"
    ? onChain.lifecycle.name
    : onChain?.lifecycle;
  const numericStatusByLifecycle = {
    1:"Awaiting members",
    2:"Ready to start",
    3:"Round active",
    4:"Ready for payout",
    5:"Round completed",
    6:"Completed",
    7:"Failure review",
    8:"Refund in progress",
    9:"Failed and refunded",
    10:"Burn refund in progress",
    11:"Burned"
  };
  const statusByLifecycle = {
    AwaitingMembers:"Awaiting members",
    Ready:"Ready to start",
    Collecting:"Round active",
    PayoutReady:"Ready for payout",
    BetweenRounds:"Round completed",
    Completed:"Completed",
    FailureReview:"Failure review",
    RefundInProgress:"Refund in progress",
    FailedRefunded:"Failed and refunded",
    BurnRefundInProgress:"Burn refund in progress",
    Burned:"Burned"
  };
  return numericStatusByLifecycle[lifecycle] || statusByLifecycle[lifecycle] || "Awaiting members";
}

function transactionFailureReason(observed) {
  const resultXdr = observed.resultXdr;
  const resultUnion = typeof resultXdr?.result === "function" ? resultXdr.result() : null;
  const resultSwitch = typeof resultUnion?.switch === "function" ? resultUnion.switch() : null;
  const resultCode = typeof resultSwitch?.name === "string" ? resultSwitch.name : null;
  return resultCode
    ? `Stellar Testnet confirmed the transaction failed (${resultCode}).`
    : "Stellar Testnet confirmed that the transaction failed.";
}

function pathIsWithin(rootPath, candidate) {
  const relative = path.relative(rootPath, candidate);
  return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`));
}

function resolvePublicFile(rootPath, requestPath) {
  let pathname;
  try { pathname = decodeURIComponent(requestPath).replace(/\\/g, "/"); }
  catch (_) { return null; }
  if (!pathname.startsWith("/") || pathname.includes("\0")) return null;

  const segments = pathname.split("/").filter(Boolean);
  if (segments.some(segment => segment === "." || segment === ".." || segment.startsWith("."))) return null;

  const resolvedRoot = path.resolve(rootPath);
  const candidate = path.resolve(resolvedRoot, `.${pathname}`);
  if (!pathIsWithin(resolvedRoot, candidate)) return null;

  const relative = path.relative(resolvedRoot, candidate).split(path.sep).join("/");
  const publicRootFiles = new Set(["index.html", "styles.css", "pot-utils.js", "app.js", "wallet-kit.bundle.js", "pot.md"]);
  const publicAsset = /^(assets|uploads)\//i.test(relative) && /\.(?:svg|ttf|woff2)$/i.test(relative);
  if (!publicRootFiles.has(relative) && !publicAsset) return null;

  try {
    const realRoot = fs.realpathSync(resolvedRoot);
    const realCandidate = fs.realpathSync(candidate);
    if (!pathIsWithin(realRoot, realCandidate) || !fs.statSync(realCandidate).isFile()) return null;
    return realCandidate;
  } catch (_) {
    return null;
  }
}

function originIsAllowed(req, expectedOrigin) {
  const origin = req.headers.origin;
  if (!origin || origin === "null") return false;
  if (expectedOrigin) return origin === expectedOrigin;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.origin === `http://${req.headers.host}` ||
      parsedOrigin.origin === `https://${req.headers.host}`;
  } catch (_) {
    return false;
  }
}

function createSessionToken(serverKeypair) {
  const nonce = crypto.randomBytes(32).toString("hex");
  const signature = crypto.createHmac("sha256", serverKeypair.secret()).update(nonce).digest("hex");
  return `${nonce}${signature}`;
}

function createSep10Jwt(serverKeypair, authDomain, address, memo) {
  const now = Math.floor(Date.now() / 1000);
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg:"EdDSA", typ:"JWT" });
  const payload = encode({
    iss:`https://${authDomain}`,
    sub:memo ? `${address}:${memo}` : address,
    iat:now,
    exp:now + 86400,
    jti:crypto.randomBytes(16).toString("hex")
  });
  const signature = Buffer.from(serverKeypair.sign(Buffer.from(`${header}.${payload}`)))
    .toString("base64url");
  return `${header}.${payload}.${signature}`;
}

function getCookieValue(req, name, serverKeypair) {
  const prefix = `${name}=`;
  const cookie = (req.headers.cookie || "").split(";").map(value => value.trim()).find(value => value.startsWith(prefix));
  if (!cookie) return null;
  const token = cookie.slice(prefix.length);
  if (!/^[a-f0-9]{128}$/.test(token)) return null;
  const nonce = token.slice(0, 64);
  const suppliedSignature = Buffer.from(token.slice(64), "hex");
  const expectedSignature = crypto.createHmac("sha256", serverKeypair.secret()).update(nonce).digest();
  return crypto.timingSafeEqual(suppliedSignature, expectedSignature) ? token : null;
}

function securityHeaders(production) {
  const headers = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
  };
  if (production) headers["Strict-Transport-Security"] = "max-age=31536000";
  return headers;
}

function createServer(options = {}) {
  StellarSdk = options.stellarSdk || require("@stellar/stellar-sdk");
  const activeStore = options.store || store;
  const env = options.env || process.env;
  const config = options.config || getRuntimeConfig(
    env,
    options.hasPersistentStore ?? supabaseStore.isConfigured,
    { serverless:options.serverless === true }
  );
  const serverKeypair = options.serverKeypair || loadServerKeypair(env, config.production);
  const adapterFactory = options.adapterFactory ||
    (contractConfig => new SorobanAdapter(contractConfig, null, StellarSdk));
  const baseSecurityHeaders = securityHeaders(config.production);
  const sessionMaxAge = 86400;
  const accountLoader = options.accountLoader ||
    (address => new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org")
      .loadAccount(address));

  function sendJson(res, status, value, headers = {}) {
    res.writeHead(status, {
      ...baseSecurityHeaders,
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      ...headers
    });
    res.end(JSON.stringify(value, (_key, item) =>
      typeof item === "bigint" ? item.toString() : item));
  }

  function requestError(statusCode, message) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
  }

  function authChallengeRateLimitKey(req) {
    const forwardedAddress = config.serverless
      ? String(req.headers["x-vercel-forwarded-for"] || "").split(",")[0].trim()
      : "";
    const clientAddress = config.serverless ? forwardedAddress : req.socket?.remoteAddress;
    if (!clientAddress || net.isIP(clientAddress) === 0) {
      throw requestError(503, "Request client identity is unavailable.");
    }
    return crypto.createHmac("sha256", serverKeypair.secret()).update(clientAddress).digest("hex");
  }

  async function verifySep10Challenge(signedTransaction, clientAddress) {
    try {
      const account = await accountLoader(clientAddress);
      const signerSummary = (account.signers || []).map(signer => ({
        key:signer.key,
        weight:signer.weight
      }));
      StellarSdk.WebAuth.verifyChallengeTxThreshold(
        signedTransaction,
        serverKeypair.publicKey(),
        TESTNET,
        account.thresholds.high_threshold,
        signerSummary,
        [config.authDomain],
        config.authDomain
      );
    } catch (error) {
      const notFound = error.response?.status === 404 || error.status === 404;
      if (!notFound) throw error;
      StellarSdk.WebAuth.verifyChallengeTxSigners(
        signedTransaction,
        serverKeypair.publicKey(),
        TESTNET,
        [clientAddress],
        [config.authDomain],
        config.authDomain
      );
    }
  }

  function readTextBody(req) {
    return new Promise((resolve, reject) => {
      const contentLength = Number(req.headers["content-length"] || 0);
      if (contentLength > MAX_JSON_BODY_BYTES) {
        reject(requestError(413, "Request body is too large."));
        return;
      }

      let size = 0;
      let body = "";
      req.on("data", chunk => {
        size += chunk.length;
        if (size > MAX_JSON_BODY_BYTES) {
          body = "";
          return;
        }
        body += chunk;
      });
      req.on("end", () => {
        if (size > MAX_JSON_BODY_BYTES) {
          reject(requestError(413, "Request body is too large."));
          return;
        }
        resolve(body);
      });
      req.on("error", reject);
    });
  }

  function readJson(req) {
    const contentType = req.headers["content-type"] || "";
    if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
      return Promise.reject(requestError(415, "Content-Type must be application/json."));
    }
    return readTextBody(req).then(body => {
      try {
        const value = body ? JSON.parse(body) : {};
        if (!value || Array.isArray(value) || typeof value !== "object") {
          throw requestError(400, "A JSON object is required.");
        }
        return value;
      } catch (error) {
        if (error.statusCode) throw error;
        throw requestError(400, "Invalid JSON.");
      }
    });
  }

  function readSep10PostBody(req) {
    const contentType = req.headers["content-type"] || "";
    if (/^application\/json(?:\s*;|$)/i.test(contentType)) {
      return readJson(req);
    }
    if (/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(contentType)) {
      return readTextBody(req).then(body => {
        const params = new URLSearchParams(body);
        return { transaction:params.get("transaction") };
      });
    }
    return Promise.reject(requestError(
      415,
      "Content-Type must be application/json or application/x-www-form-urlencoded."
    ));
  }

  async function sessionAddress(req) {
    const token = getCookieValue(req, config.sessionCookieName, serverKeypair);
    return token ? activeStore.getSessionAddress(token) : null;
  }

  async function api(req, res) {
    const requestUrl = new URL(req.url, "http://localhost");
    const pathname = requestUrl.pathname;
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      res.setHeader("Cache-Control", "no-store");
    }
    if (pathname === "/api/auth") {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      if (req.method === "OPTIONS") {
        res.writeHead(204, baseSecurityHeaders);
        res.end();
        return true;
      }
    }
    if (pathname === "/api/health" && req.method === "GET") {
      sendJson(res, 200, { status:"ok" });
      return true;
    }
    if (req.method === "POST" && pathname.startsWith("/api/") &&
        pathname !== "/api/auth" &&
        !originIsAllowed(req, config.appOrigin)) {
      sendJson(res, 403, { error: "Request origin is not allowed." });
      return true;
    }
  if (pathname === "/api/auth" && req.method === "GET") {
    const account = requestUrl.searchParams.get("account");
    const homeDomain = requestUrl.searchParams.get("home_domain");
    const memo = requestUrl.searchParams.get("memo");
    if (!StellarSdk.StrKey.isValidEd25519PublicKey(account)) {
      sendJson(res, 400, { error:"Invalid Stellar account." });
      return true;
    }
    if (homeDomain && homeDomain !== config.authDomain) {
      sendJson(res, 400, { error:"Unsupported home domain." });
      return true;
    }
    const withinRateLimit = await activeStore.consumeAuthChallengeRateLimit(
      authChallengeRateLimitKey(req)
    );
    if (!withinRateLimit) {
      sendJson(res, 429, { error:"Too many authentication challenges. Try again later." });
      return true;
    }
    let challenge;
    try {
      challenge = StellarSdk.WebAuth.buildChallengeTx(
        serverKeypair,
        account,
        config.authDomain,
        900,
        TESTNET,
        config.authDomain,
        memo
      );
    } catch (_) {
      sendJson(res, 400, { error:"Invalid SEP-10 challenge parameters." });
      return true;
    }
    const challengeBody = challengeTransactionBody(challenge);
    await activeStore.createAuthChallenge(
      challengeBody,
      account,
      challenge,
      Date.now() + 900000
    );
    sendJson(res, 200, {
      transaction:challenge,
      network_passphrase:TESTNET
    });
    return true;
  }
  if (pathname === "/api/auth" && req.method === "POST") {
    const requestBody = await readSep10PostBody(req);
    if (typeof requestBody.transaction !== "string" || !requestBody.transaction) {
      sendJson(res, 400, { error:"A signed challenge transaction is required." });
      return true;
    }
    let signedBody;
    let readChallenge;
    try {
      signedBody = challengeTransactionBody(requestBody.transaction);
      readChallenge = StellarSdk.WebAuth.readChallengeTx(
        requestBody.transaction,
        serverKeypair.publicKey(),
        TESTNET,
        [config.authDomain],
        config.authDomain
      );
    } catch (_) {
      sendJson(res, 400, { error:"Malformed or invalid challenge transaction." });
      return true;
    }
    const clientAddress = readChallenge.clientAccountID;
    const pending = await activeStore.consumeAuthChallenge(signedBody, clientAddress);
    if (!pending) {
      sendJson(res, 400, { error:"Authentication challenge not found." });
      return true;
    }
    if (pending.expiresAt <= Date.now()) {
      sendJson(res, 400, { error:"Authentication challenge expired." });
      return true;
    }
    let expectedBody;
    try {
      expectedBody = challengeTransactionBody(pending.transaction);
    } catch (_) {
      sendJson(res, 400, { error:"Malformed challenge transaction." });
      return true;
    }
    if (signedBody !== expectedBody) {
      sendJson(res, 400, { error:"Signed transaction does not match the challenge." });
      return true;
    }
    try {
      await verifySep10Challenge(requestBody.transaction, clientAddress);
    } catch (_) {
      sendJson(res, 401, { error:"Wallet ownership verification failed." });
      return true;
    }
    sendJson(res, 200, {
      token:createSep10Jwt(
        serverKeypair,
        config.authDomain,
        clientAddress,
        readChallenge.memo
      )
    });
    return true;
  }
  if (pathname === "/api/auth/challenge" && req.method === "POST") {
    const authenticatedAddress = await sessionAddress(req);
    let flowToken = getCookieValue(req, config.sessionCookieName, serverKeypair);
    if (authenticatedAddress) {
      sendJson(res, 409, { error: "Log out before connecting another wallet." });
      return true;
    }
    const withinRateLimit = await activeStore.consumeAuthChallengeRateLimit(
      authChallengeRateLimitKey(req)
    );
    if (!withinRateLimit) {
      sendJson(res, 429, { error:"Too many authentication challenges. Try again later." });
      return true;
    }
    if (!flowToken) flowToken = createSessionToken(serverKeypair);
    const body = await readJson(req);
    if (typeof body.address !== "string" || !StellarSdk.StrKey.isValidEd25519PublicKey(body.address)) {
      sendJson(res, 400, { error: "Invalid Stellar address" });
      return true;
    }
    const challenge = StellarSdk.WebAuth.buildChallengeTx(
      serverKeypair,
      body.address,
      config.authDomain,
      300,
      TESTNET,
      config.authDomain
    );
    await activeStore.createAuthChallenge(
      flowToken,
      body.address,
      challenge,
      Date.now() + 300000
    );
    sendJson(res, 200, { transaction: challenge, networkPassphrase: TESTNET }, {
      "Set-Cookie": `${config.sessionCookieName}=${flowToken}; HttpOnly; SameSite=Lax; Path=/; Max-Age=300${config.production ? "; Secure" : ""}`
    });
    return true;
  }
  if (pathname === "/api/auth/verify" && req.method === "POST") {
    const authenticatedAddress = await sessionAddress(req);
    const flowToken = getCookieValue(req, config.sessionCookieName, serverKeypair);
    if (authenticatedAddress || !flowToken) {
      sendJson(res, 409, { error: "Log out before connecting another wallet." });
      return true;
    }
    const body = await readJson(req);
    if (typeof body.address !== "string" || typeof body.signedTransaction !== "string" ||
        !StellarSdk.StrKey.isValidEd25519PublicKey(body.address)) {
      sendJson(res, 400, { error:"Malformed authentication request" });
      return true;
    }
    const pending = await activeStore.consumeAuthChallenge(flowToken, body.address);
    if (!pending) {
      sendJson(res, 400, { error:"Authentication challenge not found" });
      return true;
    }
    if (pending.expiresAt <= Date.now()) {
      sendJson(res, 400, { error:"Authentication challenge expired" });
      return true;
    }
    let signedBody;
    let expectedBody;
    try {
      signedBody = challengeTransactionBody(body.signedTransaction);
      expectedBody = challengeTransactionBody(pending.transaction);
    } catch (_) {
      sendJson(res, 400, { error:"Malformed signed challenge" });
      return true;
    }
    if (signedBody !== expectedBody) {
      sendJson(res, 400, { error:"Signed transaction does not match the authentication challenge" });
      return true;
    }
    try {
      StellarSdk.WebAuth.verifyChallengeTxSigners(
        body.signedTransaction,
        serverKeypair.publicKey(),
        TESTNET,
        [body.address],
        [config.authDomain],
        config.authDomain
      );
    } catch (_) {
      sendJson(res, 401, { error: "Wallet ownership verification failed" });
      return true;
    }
    try {
      const profile = await activeStore.getOrCreateProfile(body.address);
      await activeStore.createSession(body.address, sessionMaxAge * 1000, flowToken);
      sendJson(res, 200, { address: body.address, profile }, {
        "Set-Cookie": `${config.sessionCookieName}=${flowToken}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionMaxAge}${config.production ? "; Secure" : ""}`
      });
    } catch (error) {
      if (error.code === "23505" || error.code === "SESSION_EXISTS") {
        sendJson(res, 409, { error: "This authentication flow has already been used." });
        return true;
      }
      throw error;
    }
    return true;
  }
  if (pathname === "/api/me" && req.method === "GET") {
    const address = await sessionAddress(req);
    if (!address) { sendJson(res, 401, { authenticated:false }); return true; }
    const profile = await activeStore.getProfile(address);
    sendJson(res, 200, { authenticated:true, address, profile });
    return true;
  }
  if (pathname === "/api/transactions" && req.method === "GET") {
    const address = await sessionAddress(req);
    if (!address) { sendJson(res, 401, { error:"Authentication required" }); return true; }
    const url = new URL(req.url, "http://localhost");
    const potId = url.searchParams.get("potId");
    if (potId && !/^POT-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/.test(potId)) {
      sendJson(res, 400, { error:"Invalid Pot ID." });
      return true;
    }
    const requestedLimit = Number(url.searchParams.get("limit") || 50);
    const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 50;
    const transactions = await activeStore.listTransactions(address, potId, limit);
    sendJson(res, 200, {
      transactions:transactions.map(transaction => ({
        id:transaction.id,
        potId:transaction.potId || transaction.pot_id || null,
        method:transaction.method,
        status:transaction.status,
        hash:transaction.hash || null,
        createdAt:transaction.createdAt || transaction.created_at || null,
        updatedAt:transaction.updatedAt || transaction.updated_at || null
      }))
    });
    return true;
  }
  if (pathname === "/api/notifications" && req.method === "GET") {
    const address = await sessionAddress(req);
    if (!address) { sendJson(res, 401, { error:"Authentication required" }); return true; }
    sendJson(res, 200, { notifications: await activeStore.listNotifications(address) });
    return true;
  }
  if (pathname === "/api/notifications/read" && req.method === "POST") {
    const address = await sessionAddress(req);
    if (!address) { sendJson(res, 401, { error:"Authentication required" }); return true; }
    const body = await readJson(req);
    if (typeof body.id !== "string") { sendJson(res, 400, { error:"Invalid notification ID" }); return true; }
    const notification = await activeStore.markNotificationRead(address, body.id);
    if (!notification) { sendJson(res, 404, { error:"Notification not found" }); return true; }
    sendJson(res, 200, { notification });
    return true;
  }
  if (pathname === "/api/auth/logout" && req.method === "POST") {
    const token = getCookieValue(req, config.sessionCookieName, serverKeypair);
    if (token) await activeStore.deleteSession(token);
    sendJson(res, 200, { authenticated:false }, {
      "Set-Cookie": `${config.sessionCookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${config.production ? "; Secure" : ""}`
    });
    return true;
  }
  if (pathname === "/api/legal/accept" && req.method === "POST") {
    const address = await sessionAddress(req);
    if (!address) {
      sendJson(res, 401, { error:"Authentication required" });
      return true;
    }
    const body = await readJson(req);
    if (!body.potId || body.termsAccepted !== true || body.riskAccepted !== true) {
      sendJson(res, 400, { error:"Terms and Risk Disclosure acceptance required" });
      return true;
    }
    const potId = typeof body.potId === "string" ? body.potId.trim() : "";
    if (!/^POT-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/.test(potId)) {
      sendJson(res, 400, { error:"Invalid pot ID" });
      return true;
    }
    const record = await activeStore.recordLegalAcceptance({
      walletAddress: address,
      potId,
      termsVersion: "1.0",
      riskVersion: "1.0",
      privacyVersion: "1.0",
      context: "join_pot"
    });
    sendJson(res, 200, { accepted:true, record });
    return true;
  }
  if (pathname === "/api/contracts/config" && req.method === "GET") {
    try {
      const contractConfig = getContractConfig(options.env || process.env, StellarSdk);
      sendJson(res, 200, {
        networkId: contractConfig.networkId,
        rpcUrl: contractConfig.rpcUrl,
        sac: contractConfig.sac,
        contractId: contractConfig.contractId,
        passphrase: contractConfig.passphrase
      });
    } catch (error) {
      sendJson(res, 503, { error: error.message });
    }
    return true;
  }
  if (pathname === "/api/indexer/status" && req.method === "GET") {
    try {
      const contractConfig = getContractConfig(options.env || process.env, StellarSdk);
      const indexer = new SorobanIndexer({
        rpcUrl: contractConfig.rpcUrl,
        contractId: contractConfig.contractId,
        store: activeStore,
        stellarSdk: StellarSdk
      });
      sendJson(res, 200, await indexer.getStatus());
    } catch (error) {
      sendJson(res, 503, { error:error.message });
    }
    return true;
  }
  if (pathname === "/api/pots" && req.method === "GET") {
    const address = await sessionAddress(req);
    if (!address) { sendJson(res, 401, { error:"Authentication required" }); return true; }
    const pots = uniquePotRecords(await activeStore.listPots(address));
    let adapter = null;
    try {
      const contractConfig = getContractConfig(options.env || process.env, StellarSdk);
      if (contractConfig.contractId) adapter = adapterFactory(contractConfig);
    } catch (_) {
      adapter = null;
    }
    const stateUnavailableMessage = adapter
      ? "Live contract state could not be refreshed."
      : "Contract connection is unavailable.";
    const withChainState = await Promise.all(pots.map(async pot => {
      if (!adapter) {
        return { ...pot, onChainState:null, onChainStateError:stateUnavailableMessage };
      }
      try {
        const onChain = await adapter.read("get_pot", [pot.potId], address);
        if (onChain?.pot_id !== pot.potId) {
          return {
            ...pot,
            onChainState:null,
            onChainStateError:"The contract returned a different Pot ID."
          };
        }
        return { ...pot, onChain:true, onChainState:onChain };
      } catch (_) {
        return { ...pot, onChainState:null, onChainStateError:stateUnavailableMessage };
      }
    }));
    sendJson(res, 200, { pots:withChainState });
    return true;
  }
  if (/^\/api\/pots\/[^/]+\/preview$/.test(pathname) && req.method === "GET") {
    const potId = decodeURIComponent(pathname.split("/")[3]);
    if (!/^POT-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/.test(potId)) {
      sendJson(res, 400, { error:"Invalid Pot ID." });
      return true;
    }
    const metadata = await activeStore.getPot(potId);
    if (!metadata || !StellarSdk.StrKey.isValidEd25519PublicKey(metadata.ownerAddress)) {
      sendJson(res, 404, { error:"This Pot link could not be resolved. Connect a wallet or check the link." });
      return true;
    }
    try {
      const contractConfig = getContractConfig(options.env || process.env, StellarSdk);
      if (!contractConfig.contractId) {
        sendJson(res, 503, { error:"Pot details are temporarily unavailable." });
        return true;
      }
      const adapter = adapterFactory(contractConfig);
      const onChain = await adapter.read("get_pot", [potId], metadata.ownerAddress);
      if (!onChain || onChain.pot_id !== potId) {
        sendJson(res, 502, { error:"The configured contract returned a different Pot ID." });
        return true;
      }
      sendJson(res, 200, {
        pot:{
          potId,
          name:onChain.name || metadata.name,
          targetCount:onChain.target_count,
          fixedContribution:onChain.fixed_contribution
        },
        onChain,
        status:"Observed contract state"
      });
    } catch (error) {
      if (isMissingPotStorage(error)) {
        sendJson(res, 404, { error:`No on-chain Pot record exists for ${potId}.` });
      } else {
        sendJson(res, 503, { error:"Pot details are temporarily unavailable." });
      }
    }
    return true;
  }
  if (/^\/api\/pots\/[^/]+$/.test(pathname) && req.method === "GET") {
    const address = await sessionAddress(req);
    if (!address) { sendJson(res, 401, { error:"Authentication required" }); return true; }
    const potId = decodeURIComponent(pathname.split("/").pop());
    const metadata = await activeStore.getPot(potId);
    try {
      const contractConfig = getContractConfig(options.env || process.env, StellarSdk);
      if (!contractConfig.contractId) {
        sendJson(res, 200, { pot:metadata, onChain:null, status:"Contract not configured" });
        return true;
      }
      const adapter = adapterFactory(contractConfig);
      const onChain = await adapter.read("get_pot", [potId], address);
      if (!onChain || onChain.pot_id !== potId) {
        sendJson(res, 502, {
          pot:metadata,
          onChain:null,
          status:"Contract response mismatch",
          error:"The configured contract returned a different Pot ID."
        });
        return true;
      }
      if (metadata) {
        await activeStore.upsertPot({
          ...metadata,
          name:onChain.name || metadata.name,
          members:Array.isArray(onChain.members) ? onChain.members : metadata.members,
          targetCount:onChain.target_count ?? metadata.targetCount,
          fixedContribution:onChain.fixed_contribution ?? metadata.fixedContribution,
          onChain:true,
          status:lifecycleStatus(onChain)
        });
      }
      let potActivityState = null;
      let memberContributionStatus = null;
      let memberContributionError = null;
      if (Array.isArray(onChain.members) && onChain.members.includes(address) &&
          Number.isInteger(Number(onChain.round)) && Number(onChain.round) > 0) {
        try {
          if (typeof adapter.hasMemberContributed !== "function") {
            throw new Error("Member contribution lookup is unavailable.");
          }
          memberContributionStatus = await adapter.hasMemberContributed(
            potId,
            Number(onChain.round),
            address
          );
        } catch (_) {
          memberContributionError = "Could not verify your current-round contribution on the contract.";
        }
      }
      let recentActivity = [];
      if ([onChain.creator, onChain.curator].includes(address) ||
          (Array.isArray(onChain.members) && onChain.members.includes(address))) {
        try {
          if (typeof activeStore.listPotTransactions !== "function") {
            potActivityState = {
              available:false,
              error:"Pot action history is unavailable from the application transaction store."
            };
          } else {
            const potTransactions = await activeStore.listPotTransactions(potId);
            const activityState = derivePotActivityState(
              potTransactions,
              onChain,
              potId,
              contractConfig.passphrase
            );
            recentActivity = potTransactions
              .filter(transaction => String(transaction.status || "").toUpperCase() === "SUCCESS")
              .sort((left, right) =>
                String(right.updatedAt || right.createdAt || "")
                  .localeCompare(String(left.updatedAt || left.createdAt || "")))
              .slice(0, 4)
              .map(transaction => ({
                method:transaction.method,
                confirmedAt:transaction.updatedAt || transaction.createdAt || null
              }));
            const isManager = [onChain.creator, onChain.curator].includes(address);
            potActivityState = {
              ...activityState,
              invitations:isManager ? activityState.invitations : undefined
            };
          }
        } catch (_) {
          potActivityState = {
            available:false,
            error:"Pot action history could not be reconciled. Do not repeat an action until transaction status is checked."
          };
        }
      }
      sendJson(res, 200, {
        pot:metadata,
        onChain,
        status:"Observed contract state",
        potActivityState,
        memberContributionStatus,
        memberContributionError,
        recentActivity
      });
    } catch (error) {
      if (isMissingPotStorage(error)) {
        sendJson(res, 404, {
          pot:metadata,
          onChain:null,
          status:"Pot not found on Stellar Testnet",
          error:`No on-chain Pot record exists for ${potId}. Saved application metadata is not proof of contract creation.`,
          contractError:"HostError: Error(Storage, MissingValue)"
        });
        return true;
      }
      sendJson(res, 200, { pot:metadata, onChain:null, status:"Contract read unavailable", error:error.message });
    }
    return true;
  }
  if (pathname === "/api/pots" && req.method === "POST") {
    const address = await sessionAddress(req);
    if (!address) { sendJson(res, 401, { error:"Authentication required" }); return true; }
    const body = await readJson(req);
    const fixedContribution = parseXlmToStroops(body.contributionAmount);
    const contributionFrequency = body.contributionFrequency ?? null;
    if (typeof body.name !== "string" || !body.name.trim() || body.name.length > 50 ||
        !Number.isInteger(body.targetCount) || body.targetCount < 3 || body.targetCount > 10 ||
        !fixedContribution || BigInt(fixedContribution) < 10_000_000n ||
        (contributionFrequency !== null && !isContributionFrequency(contributionFrequency))) {
      sendJson(res, 400, { error:"Invalid pot configuration" });
      return true;
    }
    const potId = `POT-${crypto.randomBytes(5).toString("hex").toUpperCase().replace(/[ILO]/g, "X").slice(0,8).padEnd(8,"X")}`;
    const pot = await activeStore.upsertPot({
      potId,
      name: body.name.trim(),
      ownerAddress: address,
      members: [address],
      status: "Creation pending",
      targetCount: body.targetCount,
      fixedContribution,
      contributionFrequency,
      onChain: false
    });
    sendJson(res, 201, { pot });
    return true;
  }
  if (pathname === "/api/contracts/prepare" && req.method === "POST") {
    const address = await sessionAddress(req);
    if (!address) { sendJson(res, 401, { error:"Authentication required" }); return true; }
    const body = await readJson(req);
    if (typeof body.method !== "string" || !Array.isArray(body.args) ||
        body.source && body.source !== address) {
      sendJson(res, 400, { error:"Invalid transaction preparation request" });
      return true;
    }
    const disallowedPreparationMethods = new Set(["initialize","get_pot","get_refund"]);
    if (disallowedPreparationMethods.has(body.method)) {
      sendJson(res, 400, { error:"This contract operation is not prepared through this endpoint." });
      return true;
    }
    const { METHODS } = require("./soroban-adapter");
    const types = METHODS[body.method];
    if (!types || types.length !== body.args.length) {
      sendJson(res, 400, { error:"Unsupported contract method or argument count." });
      return true;
    }
    const argMap = Object.fromEntries(types.map(([name], index) => [name, body.args[index]]));
    if (typeof argMap.pot_id === "string" && !/^POT-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/.test(argMap.pot_id)) {
      sendJson(res, 400, { error:"Invalid Pot ID." });
      return true;
    }
    if (body.method === "create_pot") {
      if (!Number.isInteger(Number(argMap.configured_target)) ||
          Number(argMap.configured_target) < 3 || Number(argMap.configured_target) > 10 ||
          !/^\d+$/.test(String(argMap.fixed_contribution)) ||
          BigInt(argMap.fixed_contribution) < 10_000_000n) {
        sendJson(res, 400, { error:"Invalid contribution or member capacity." });
        return true;
      }
    }
    if (body.method === "contribute") {
      if (!/^\d+$/.test(String(argMap.amount)) ||
          BigInt(argMap.amount) < 10_000_000n) {
        sendJson(res, 400, { error:"Invalid contribution amount." });
        return true;
      }
    }
    const selfAddressArgumentsByMethod = {
      create_pot:["creator"],
      invite_member:["actor"],
      revoke_invitation:["actor"],
      join_pot:["invitee"],
      start_round:["actor"],
      contribute:["member"],
      request_exit:["member"],
      approve_exit:["actor"],
      start_election:["initiator"],
      vote_curator:["voter"],
      propose_failure:["initiator"],
      confirm_failure:["member"],
      claim_refund:["member"],
      burn_pot:["actor"]
    };
    for (const argName of selfAddressArgumentsByMethod[body.method] || []) {
      if (Object.prototype.hasOwnProperty.call(argMap, argName) &&
          typeof argMap[argName] === "string" && argMap[argName] !== address) {
        sendJson(res, 403, { error:`${argName} must match the authenticated wallet.` });
        return true;
      }
    }
    try {
      const contractConfig = getContractConfig(options.env || process.env, StellarSdk);
      const adapter = adapterFactory(contractConfig);
      const prepared = await adapter.prepare(body.method, body.args, address);
      const id = crypto.randomUUID();
      await activeStore.recordTransaction({
        id,
        walletAddress: address,
        potId: body.potId || null,
        method: body.method,
        status: "Prepared",
        xdr: prepared.toXDR()
      });
      sendJson(res, 200, { id, status:"Prepared", xdr:prepared.toXDR(), networkPassphrase:contractConfig.passphrase });
    } catch (error) {
      sendJson(res, 503, { error:error.message });
    }
    return true;
  }
  if (pathname === "/api/contracts/submit" && req.method === "POST") {
    const address = await sessionAddress(req);
    if (!address) { sendJson(res, 401, { error:"Authentication required" }); return true; }
    const body = await readJson(req);
    if (typeof body.id !== "string" || typeof body.signedXdr !== "string") {
      sendJson(res, 400, { error:"Invalid submitted transaction" });
      return true;
    }
    const stored = await activeStore.getTransaction(body.id);
    if (!stored || stored.walletAddress !== address) {
      sendJson(res, 404, {
        error:"The saved transaction record is unavailable for this authenticated wallet.",
        code:"TRANSACTION_RECORD_NOT_FOUND",
        outcome:"unresolved"
      });
      return true;
    }
    try {
      const contractConfig = getContractConfig(options.env || process.env, StellarSdk);
      const adapter = adapterFactory(contractConfig);
      let signed;
      let storedBody;
      let signedBody;
      try {
        signed = StellarSdk.TransactionBuilder.fromXDR(body.signedXdr, contractConfig.passphrase);
        storedBody = transactionBody(stored.xdr, contractConfig.passphrase);
        signedBody = transactionBody(body.signedXdr, contractConfig.passphrase);
      } catch (_) {
        sendJson(res, 400, { error:"Malformed signed transaction" });
        return true;
      }
      if (!stored.xdr || storedBody !== signedBody) {
        sendJson(res, 400, { error:"Signed transaction does not match the prepared transaction" });
        return true;
      }
      if (signed.source !== address) {
        sendJson(res, 403, { error:"Signed transaction source does not match the authenticated wallet" });
        return true;
      }
      const hash = transactionHash(signed);
      if (stored.hash) {
        if (stored.hash.toLowerCase() !== hash.toLowerCase()) {
          sendJson(res, 409, {
            id:body.id,
            status:"UNRESOLVED",
            hash:stored.hash,
            error:"A different transaction hash is already associated with this transaction record."
          });
          return true;
        }
        sendJson(res, 200, {
          id:body.id,
          status:stored.status === "SUCCESS" || stored.status === "FAILED"
            ? stored.status
            : "SUBMITTED",
          hash:stored.hash,
          alreadySubmitted:true
        });
        return true;
      }
      const claimed = await activeStore.claimTransactionSubmission(body.id, address, hash);
      if (!claimed) {
        const latest = await activeStore.getTransaction(body.id);
        if (latest?.walletAddress === address && latest.hash?.toLowerCase() === hash.toLowerCase()) {
          sendJson(res, 200, {
            id:body.id,
            status:latest.status === "SUCCESS" || latest.status === "FAILED" ? latest.status : "SUBMITTED",
            hash:latest.hash,
            alreadySubmitted:true
          });
          return true;
        }
        sendJson(res, 409, {
          id:body.id,
          status:"UNRESOLVED",
          hash:latest?.hash || null,
          error:"This transaction is no longer available for a first submission."
        });
        return true;
      }
      try {
        const sent = await adapter.send(body.signedXdr);
        const sentHash = typeof sent.hash === "string" ? sent.hash.toLowerCase() : null;
        if (sentHash && sentHash !== hash.toLowerCase()) {
          sendJson(res, 202, {
            id:body.id,
            status:"UNRESOLVED",
            chainStatus:sent.status || "UNKNOWN",
            hash,
            message:"The RPC returned a different hash; the submitted transaction remains unresolved."
          });
          return true;
        }
        const status = sent.status === "PENDING" || sent.status === "DUPLICATE"
          ? "Submitted"
          : "Submitting";
        await activeStore.recordTransaction({ ...claimed, status, hash });
        sendJson(res, 202, {
          id:body.id,
          status:sent.status === "PENDING" || sent.status === "DUPLICATE" ? "SUBMITTED" : "UNRESOLVED",
          chainStatus:sent.status || "UNKNOWN",
          hash,
          submissionError:sent.status === "ERROR" ? "The RPC did not accept the transaction for immediate tracking." : undefined
        });
      } catch (error) {
        await activeStore.recordTransaction({ ...claimed, status:"Submitting", hash });
        sendJson(res, 202, {
          id:body.id,
          status:"UNRESOLVED",
          hash,
          submissionError:`The RPC submission response was unavailable: ${error.message}`
        });
      }
    } catch (error) {
      sendJson(res, 502, { error:error.message });
    }
    return true;
  }
  if (/^\/api\/contracts\/transactions\/[^/]+$/.test(pathname) && req.method === "GET") {
    const address = await sessionAddress(req);
    if (!address) { sendJson(res, 401, { error:"Authentication required" }); return true; }
    const id = pathname.split("/").pop();
    const stored = await activeStore.getTransaction(id);
    if (!stored || stored.walletAddress !== address) {
      sendJson(res, 404, {
        error:"The saved transaction record is unavailable for this authenticated wallet.",
        code:"TRANSACTION_RECORD_NOT_FOUND",
        outcome:"unresolved"
      });
      return true;
    }
    if (stored.hash) {
      try {
        const contractConfig = getContractConfig(options.env || process.env, StellarSdk);
        const adapter = adapterFactory(contractConfig);
        const observed = await adapter.getTransaction(stored.hash);
        const chainStatus = String(observed.status || "UNKNOWN").toUpperCase();
        const status = chainStatus === "SUCCESS" || chainStatus === "FAILED"
          ? chainStatus
          : chainStatus === "PENDING" ? "PENDING" : "UNRESOLVED";
        if (status === "SUCCESS" || status === "FAILED") {
          await activeStore.recordTransaction({ ...stored, status });
        } else if (stored.status !== "Submitted" && stored.status !== "Submitting") {
          await activeStore.recordTransaction({ ...stored, status:"Submitted" });
        }
        let potStateVerified = null;
        let contractReadError;
        if (status === "SUCCESS" && stored.potId) {
          try {
            const onChain = await adapter.read("get_pot", [stored.potId], address);
            if (onChain?.pot_id !== stored.potId) {
              throw new Error("The confirmed transaction did not return the expected Pot ID.");
            }
            const metadata = await activeStore.getPot(stored.potId);
            if (metadata) {
              const round = Number(onChain.round);
              const confirmedAt = Number(observed.createdAt);
              const startsScheduleCycle = stored.method === "start_round" &&
                Number.isInteger(round) && round > 0 &&
                Number.isFinite(confirmedAt) && confirmedAt > 0;
              const scheduleAnchorAt = startsScheduleCycle
                ? new Date(confirmedAt).toISOString()
                : metadata.scheduleAnchorAt || null;
              await activeStore.upsertPot({
                ...metadata,
                name:onChain.name || metadata.name,
                members:Array.isArray(onChain.members) ? onChain.members : metadata.members,
                targetCount:onChain.target_count ?? metadata.targetCount,
                fixedContribution:onChain.fixed_contribution ?? metadata.fixedContribution,
                scheduleAnchorRound:startsScheduleCycle ? round : metadata.scheduleAnchorRound || null,
                scheduleAnchorAt,
                onChain:true,
                status:lifecycleStatus(onChain)
              });
            }
            potStateVerified = Boolean(metadata);
          } catch (error) {
            potStateVerified = false;
            contractReadError = error.message;
          }
        }
        sendJson(res, 200, {
          id,
          status,
          chainStatus,
          hash:stored.hash,
          potStateVerified,
          contractReadError,
          failureReason:status === "FAILED" ? transactionFailureReason(observed) : undefined
        });
        return true;
      } catch (error) {
        sendJson(res, 200, {
          id,
          status:"UNRESOLVED",
          chainStatus:null,
          hash:stored.hash,
          reconciliationError:error.message
        });
        return true;
      }
    }
    sendJson(res, 200, {
      id,
      status:stored.status === "Prepared" ? "PREPARED" : "UNRESOLVED",
      chainStatus:null,
      hash:null,
      message:"No network transaction hash has been recorded; the transaction outcome is not confirmed."
    });
    return true;
  }
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    sendJson(res, 404, { error: "API route not found." });
    return true;
  }
  return false;
  }

  function serve(req, res) {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { ...baseSecurityHeaders, Allow: "GET, HEAD" }).end();
      return;
    }

    let pathname;
    try { pathname = new URL(req.url, "http://localhost").pathname; }
    catch (_) {
      res.writeHead(400, baseSecurityHeaders).end("Bad request");
      return;
    }
    const requestedPath = pathname === "/" ? "/index.html" : pathname;
    let filePath = resolvePublicFile(root, requestedPath);
    if (!filePath) {
      const lastSegment = pathname.split("/").pop() || "";
      if (pathname.split("/").some(segment => segment.startsWith(".")) || path.extname(lastSegment)) {
        res.writeHead(404, { ...baseSecurityHeaders, "Cache-Control": "no-store" }).end("Not found");
        return;
      }
      filePath = path.join(root, "index.html");
    }

    fs.readFile(filePath, (error, data) => {
      if (error) {
        res.writeHead(404, { ...baseSecurityHeaders, "Cache-Control": "no-store" }).end("Not found");
        return;
      }
      res.writeHead(200, {
        ...baseSecurityHeaders,
        "Cache-Control": "no-cache",
        "Content-Type": mime[path.extname(filePath)] || "application/octet-stream"
      });
      res.end(req.method === "HEAD" ? undefined : data);
    });
  }

  return http.createServer((req, res) => {
    api(req, res).then(handled => {
      if (!handled) serve(req, res);
    }).catch(error => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (!error.statusCode) console.error("GTpot request failed.");
      sendJson(res, error.statusCode || 500, {
        error: error.statusCode ? error.message : "Internal server error."
      });
    });
  });
}

if (require.main === module) {
  const config = getRuntimeConfig(process.env, supabaseStore.isConfigured);
  const server = createServer({ config });
  server.listen(config.port, config.host, () => {
    console.log(`GTpot listening on ${config.host}:${config.port}`);
  });
}

module.exports = { createServer, getRuntimeConfig, resolvePublicFile, parseXlmToStroops, lifecycleStatus };
