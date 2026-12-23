const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("node:crypto");
require("dotenv").config({ path: path.join(__dirname, ".env.local") });
const StellarSdk = require("@stellar/stellar-sdk");
const store = require("./storage");
const supabaseStore = require("./storage-supabase");

const root = __dirname;
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
};

const TESTNET = StellarSdk.Networks.TESTNET;
const signingKeyFile = path.join(root, ".gtpot-sep10-dev-key");
const MAX_JSON_BODY_BYTES = 16 * 1024;
const MAX_PENDING_CHALLENGES = 10000;

function getRuntimeConfig(env = process.env, hasPersistentStore = supabaseStore.isConfigured) {
  const production = env.NODE_ENV === "production";
  const port = Number(env.PORT || (production ? 0 : 4173));
  if (!Number.isInteger(port) || port < (production ? 1 : 0) || port > 65535) {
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
    port,
    host: env.HOST || (production ? "0.0.0.0" : "127.0.0.1"),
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
  const publicRootFiles = new Set(["index.html", "styles.css", "app.js", "wallet-kit.bundle.js"]);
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
  const activeStore = options.store || store;
  const config = options.config || getRuntimeConfig(
    options.env || process.env,
    options.hasPersistentStore ?? supabaseStore.isConfigured
  );
  const serverKeypair = options.serverKeypair || loadServerKeypair(options.env || process.env, config.production);
  const challenges = options.challenges || new Map();
  const baseSecurityHeaders = securityHeaders(config.production);
  const sessionMaxAge = 86400;

  function sendJson(res, status, value, headers = {}) {
    res.writeHead(status, {
      ...baseSecurityHeaders,
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      ...headers
    });
    res.end(JSON.stringify(value));
  }

  function requestError(statusCode, message) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
  }

  function readJson(req) {
    return new Promise((resolve, reject) => {
      const contentType = req.headers["content-type"] || "";
      if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
        reject(requestError(415, "Content-Type must be application/json."));
        return;
      }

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
        try {
          const value = body ? JSON.parse(body) : {};
          if (!value || Array.isArray(value) || typeof value !== "object") {
            reject(requestError(400, "A JSON object is required."));
            return;
          }
          resolve(value);
        } catch (_) {
          reject(requestError(400, "Invalid JSON."));
        }
      });
      req.on("error", reject);
    });
  }

  async function sessionAddress(req) {
    const token = getCookieValue(req, config.sessionCookieName, serverKeypair);
    return token ? activeStore.getSessionAddress(token) : null;
  }

  async function api(req, res) {
    const pathname = new URL(req.url, "http://localhost").pathname;
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      res.setHeader("Cache-Control", "no-store");
    }
    if (req.method === "POST" && pathname.startsWith("/api/") &&
        !originIsAllowed(req, config.appOrigin)) {
      sendJson(res, 403, { error: "Request origin is not allowed." });
      return true;
    }
  if (pathname === "/api/auth/challenge" && req.method === "POST") {
    const authenticatedAddress = await sessionAddress(req);
    let flowToken = getCookieValue(req, config.sessionCookieName, serverKeypair);
    if (authenticatedAddress) {
      sendJson(res, 409, { error: "Log out before connecting another wallet." });
      return true;
    }
    if (!flowToken) flowToken = createSessionToken(serverKeypair);
    const body = await readJson(req);
    if (typeof body.address !== "string" || !StellarSdk.StrKey.isValidEd25519PublicKey(body.address)) {
      sendJson(res, 400, { error: "Invalid Stellar address" });
      return true;
    }
    for (const [address, pending] of challenges) {
      if (pending.expiresAt <= Date.now()) challenges.delete(address);
    }
    const challengeKey = `${flowToken}:${body.address}`;
    if (!challenges.has(challengeKey) && challenges.size >= MAX_PENDING_CHALLENGES) {
      sendJson(res, 429, { error: "Too many pending authentication challenges." });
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
    challenges.set(challengeKey, { transaction: challenge, expiresAt: Date.now() + 300000, flowToken });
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
    const challengeKey = `${flowToken}:${body.address}`;
    const pending = challenges.get(challengeKey);
    if (!pending) {
      sendJson(res, 400, { error:"Authentication challenge not found" });
      return true;
    }
    if (pending.expiresAt <= Date.now()) {
      challenges.delete(challengeKey);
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
    challenges.delete(challengeKey);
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
    if (!potId || potId.length > 128 || /[\u0000-\u001f\u007f]/.test(potId)) {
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

module.exports = { createServer, getRuntimeConfig, resolvePublicFile };
