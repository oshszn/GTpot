const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const StellarSdk = require("@stellar/stellar-sdk");
const { buildVercelOutput, createStellarToml } = require("../build-vercel");
const { createVercelHandler } = require("../api/[...route]");
const { createServer } = require("../server");

test("Vercel handler delegates requests to the existing HTTP server", async () => {
  const server = new EventEmitter();
  let observed;
  server.on("request", (req, res) => { observed = [req, res]; });
  const handler = createVercelHandler(() => server);
  const request = {};
  const response = {};

  await handler(request, response);

  assert.deepEqual(observed, [request, response]);
});

test("Vercel handler starts in production without a TCP PORT", async () => {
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
    url:"/api/health",
    headers:{},
    socket:{ remoteAddress:"127.0.0.1" }
  }, response);
  await completed;

  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), { status:"ok" });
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
