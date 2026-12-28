const fs = require("node:fs");
const path = require("node:path");
const StellarSdk = require("@stellar/stellar-sdk");

const STATIC_FILES = [
  "index.html",
  "styles.css",
  "pot-utils.js",
  "app.js",
  "wallet-kit.bundle.js",
  "pot.md"
];
const PUBLIC_ASSET_EXTENSIONS = new Set([".svg", ".ttf", ".woff2"]);

function createStellarToml(env = process.env) {
  const secret = env.GTPOT_SEP10_SIGNING_KEY;
  if (!secret) {
    if (env.VERCEL_ENV === "production") {
      throw new Error("GTPOT_SEP10_SIGNING_KEY is required for the production Stellar domain configuration.");
    }
    return null;
  }
  if (env.GTPOT_AUTH_DOMAIN !== "grouptrustpot.xyz") {
    throw new Error("GTPOT_AUTH_DOMAIN must be grouptrustpot.xyz for the production Stellar domain configuration.");
  }
  if ((env.GTPOT_STELLAR_NETWORK || "testnet").toLowerCase() !== "testnet") {
    throw new Error("GTpot's current Stellar domain configuration must use Testnet.");
  }

  let serverKeypair;
  try {
    serverKeypair = StellarSdk.Keypair.fromSecret(secret);
  } catch (_) {
    throw new Error("GTPOT_SEP10_SIGNING_KEY is not a valid Stellar secret key.");
  }

  return [
    'VERSION = "2.7.0"',
    `NETWORK_PASSPHRASE = "${StellarSdk.Networks.TESTNET}"`,
    `SIGNING_KEY = "${serverKeypair.publicKey()}"`,
    'WEB_AUTH_ENDPOINT = "https://grouptrustpot.xyz/api/auth"',
    ""
  ].join("\n");
}

function copyPublicAssets(source, destination) {
  if (!fs.existsSync(source)) return;
  for (const entry of fs.readdirSync(source, { withFileTypes:true })) {
    const sourcePath = path.join(source, entry.name);
    const destinationPath = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      copyPublicAssets(sourcePath, destinationPath);
    } else if (PUBLIC_ASSET_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      fs.mkdirSync(destination, { recursive:true });
      fs.copyFileSync(sourcePath, destinationPath);
    }
  }
}

function buildVercelOutput(root = __dirname, env = process.env) {
  const output = path.join(root, "dist");
  const stellarToml = createStellarToml(env);
  fs.rmSync(output, { recursive:true, force:true });
  fs.mkdirSync(output, { recursive:true });

  for (const file of STATIC_FILES) {
    const source = path.join(root, file);
    if (!fs.existsSync(source)) throw new Error(`Missing Vercel public file: ${file}`);
    fs.copyFileSync(source, path.join(output, file));
  }
  copyPublicAssets(path.join(root, "assets"), path.join(output, "assets"));
  copyPublicAssets(path.join(root, "uploads"), path.join(output, "uploads"));

  if (stellarToml) {
    const wellKnown = path.join(output, ".well-known");
    fs.mkdirSync(wellKnown, { recursive:true });
    fs.writeFileSync(path.join(wellKnown, "stellar.toml"), stellarToml, { mode:0o644 });
  }
}

if (require.main === module) buildVercelOutput();

module.exports = { buildVercelOutput, createStellarToml };
