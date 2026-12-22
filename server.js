const http = require("http");
const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env.local") });
const StellarSdk = require("@stellar/stellar-sdk");
const store = require("./storage");

const root = __dirname;
const port = Number(process.env.PORT || 4173);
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
const authDomain = process.env.GTPOT_AUTH_DOMAIN || "grouptrustpot.xyz";
const signingKeyFile = path.join(root, ".gtpot-sep10-dev-key");
function loadServerKeypair() {
  let secret = process.env.GTPOT_SEP10_SIGNING_KEY;
  if (!secret && fs.existsSync(signingKeyFile)) secret = fs.readFileSync(signingKeyFile, "utf8").trim();
  if (!secret) {
    secret = StellarSdk.Keypair.random().secret();
    fs.writeFileSync(signingKeyFile, secret, { mode: 0o600 });
  }
  try { return StellarSdk.Keypair.fromSecret(secret); }
  catch (_) { throw new Error("GTPOT_SEP10_SIGNING_KEY is not a valid Stellar secret key"); }
}
const serverKeypair = loadServerKeypair();
const challenges = new Map();
function challengeTransactionBody(xdr) {
  const envelope = StellarSdk.TransactionBuilder.fromXDR(xdr, TESTNET).toEnvelope();
  return envelope.v1.tx.toXDR("base64");
}
async function sessionAddress(req) {
  const cookie = (req.headers.cookie || "").split(";").map(v => v.trim()).find(v => v.startsWith("gtpot_session="));
  if (!cookie) return null;
  const token = cookie.slice("gtpot_session=".length);
  return store.getSessionAddress(token);
}
function sendJson(res, status, value, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(value));
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch (_) { reject(new Error("Invalid JSON")); }
    });
  });
}
async function api(req, res) {
  const pathname = req.url.split("?")[0];
  if (pathname === "/api/auth/challenge" && req.method === "POST") {
    const body = await readJson(req);
    if (!body.address || !StellarSdk.StrKey.isValidEd25519PublicKey(body.address)) {
      sendJson(res, 400, { error: "Invalid Stellar address" });
      return true;
    }
    const challenge = StellarSdk.WebAuth.buildChallengeTx(
      serverKeypair,
      body.address,
      authDomain,
      300,
      TESTNET,
      authDomain
    );
    challenges.set(body.address, { transaction: challenge, expiresAt: Date.now() + 300000 });
    sendJson(res, 200, { transaction: challenge, networkPassphrase: TESTNET });
    return true;
  }
  if (pathname === "/api/auth/verify" && req.method === "POST") {
    const body = await readJson(req);
    if (!body.address || !body.signedTransaction ||
        !StellarSdk.StrKey.isValidEd25519PublicKey(body.address)) {
      sendJson(res, 400, { error:"Malformed authentication request" });
      return true;
    }
    const pending = challenges.get(body.address);
    if (!pending) {
      sendJson(res, 400, { error:"Authentication challenge not found" });
      return true;
    }
    if (pending.expiresAt <= Date.now()) {
      challenges.delete(body.address);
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
        [authDomain],
        authDomain
      );
    } catch (_) {
      sendJson(res, 401, { error: "Wallet ownership verification failed" });
      return true;
    }
    challenges.delete(body.address);
    const profile = await store.getOrCreateProfile(body.address);
    const token = await store.createSession(body.address);
    sendJson(res, 200, { address: body.address, profile }, {
      "Set-Cookie": `gtpot_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`
    });
    return true;
  }
  if (pathname === "/api/me" && req.method === "GET") {
    const address = await sessionAddress(req);
    if (!address) { sendJson(res, 401, { authenticated:false }); return true; }
    const profile = await store.getProfile(address);
    sendJson(res, 200, { authenticated:true, address, profile });
    return true;
  }
  if (pathname === "/api/auth/logout" && req.method === "POST") {
    const cookie = (req.headers.cookie || "").split(";").map(v => v.trim()).find(v => v.startsWith("gtpot_session="));
    if (cookie) {
      await store.deleteSession(cookie.slice("gtpot_session=".length));
    }
    sendJson(res, 200, { authenticated:false }, { "Set-Cookie": "gtpot_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0" });
    return true;
  }
  return false;
}

http.createServer((req, res) => {
  api(req, res).then(handled => {
    if (handled) return;
    serve(req, res);
  }).catch(error => {
    console.error("GTpot API error:", error);
    sendJson(res, 400, { error:"Invalid request" });
  });
}).listen(port, () => console.log(`GTpot running at http://localhost:${port}`));

function serve(req, res) {
  const pathname = decodeURIComponent(req.url.split("?")[0]);
  const requested = pathname === "/" ? "/index.html" : pathname;
  let filePath = path.resolve(root, "." + requested);
  if (!filePath.startsWith(root)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(root, "index.html");
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404).end("Not found");
      return;
    }
    res.writeHead(200, { "Content-Type": mime[path.extname(filePath)] || "application/octet-stream" });
    res.end(data);
  });
}
