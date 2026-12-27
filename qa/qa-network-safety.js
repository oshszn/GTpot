const StellarSdk = require("@stellar/stellar-sdk");
const fs = require("node:fs");
const path = require("node:path");

const TESTNET_PASS_PHRASE = StellarSdk.Networks.TESTNET;
const TESTNET_RPC_URL = "https://soroban-testnet.stellar.org";
const TESTNET_HORIZON_URL = "https://horizon-testnet.stellar.org";
const MAINNET_RPC_URLS = new Set([
  "https://soroban-rpc.mainnet.stellar.org",
  "https://mainnet.sorobanrpc.com"
]);
const MAINNET_HORIZON_URLS = new Set([
  "https://horizon.stellar.org",
  "https://horizon-mainnet.stellar.org"
]);

function normalizeUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/$/, "");
  } catch (_) {
    return null;
  }
}

function validateNetworkConfig(env = process.env) {
  const designation = String(env.GTPOT_STELLAR_NETWORK || "testnet").toLowerCase();
  const rpcUrl = normalizeUrl(env.GTPOT_TESTNET_RPC_URL || TESTNET_RPC_URL);
  const horizonUrl = normalizeUrl(env.GTPOT_TESTNET_HORIZON_URL || TESTNET_HORIZON_URL);
  const passphrase = env.GTPOT_TESTNET_NETWORK_PASSPHRASE || TESTNET_PASS_PHRASE;
  const errors = [];

  if (designation !== "testnet") errors.push("GTPOT_STELLAR_NETWORK must be TESTNET.");
  if (passphrase !== TESTNET_PASS_PHRASE) errors.push("The configured Stellar passphrase is not Testnet.");
  if (rpcUrl !== TESTNET_RPC_URL) errors.push("The configured RPC is not the approved Stellar Testnet RPC.");
  if (horizonUrl !== TESTNET_HORIZON_URL) errors.push("The configured Horizon endpoint is not Stellar Testnet.");
  if (MAINNET_RPC_URLS.has(rpcUrl)) errors.push("A known Mainnet RPC endpoint is prohibited.");
  if (MAINNET_HORIZON_URLS.has(horizonUrl)) errors.push("A known Mainnet Horizon endpoint is prohibited.");
  if (passphrase === StellarSdk.Networks.PUBLIC) errors.push("The Public network passphrase is prohibited.");

  return {
    ok:errors.length === 0,
    network:"TESTNET",
    passphrase,
    rpcUrl,
    horizonUrl,
    errors
  };
}

function validateQaEnvironment(env = process.env) {
  const network = validateNetworkConfig(env);
  const errors = [...network.errors];
  if (String(env.GTPOT_QA_MODE || "").toLowerCase() !== "true") {
    errors.push("GTPOT_QA_MODE=true is required.");
  }
  if (env.NODE_ENV === "production") {
    errors.push("QA signing is prohibited in NODE_ENV=production.");
  }
  return { ...network, ok:network.ok && errors.length === 0, errors };
}

function validateQaTestnetWriteEnvironment(env = process.env) {
  const qa = validateQaEnvironment(env);
  const errors = [...qa.errors];
  if (String(env.GTPOT_QA_ALLOW_TESTNET_WRITES || "").toLowerCase() !== "true") {
    errors.push("GTPOT_QA_ALLOW_TESTNET_WRITES=true is required.");
  }
  if (String(env.GTPOT_QA_PHASE3_AUTHORIZED || "").toLowerCase() !== "true") {
    errors.push("GTPOT_QA_PHASE3_AUTHORIZED=true is required as explicit Phase 3 authorization.");
  }
  return { ...qa, ok:errors.length === 0, errors };
}

function loadQaRegistry(secretFile = path.join(process.cwd(), ".gtpot-qa-secrets.local.json")) {
  if (!fs.existsSync(secretFile)) {
    throw new Error("The four-wallet QA secrets registry does not exist.");
  }
  let registry;
  try {
    registry = JSON.parse(fs.readFileSync(secretFile, "utf8"));
  } catch (_) {
    throw new Error("The QA secrets registry is invalid JSON.");
  }
  if (registry.network !== "TESTNET") {
    throw new Error("The QA secrets registry is not designated for Stellar Testnet.");
  }
  const roles = ["CREATOR", "CURATOR", "MEMBER_2", "MEMBER_3"];
  if (!registry.wallets || Array.isArray(registry.wallets)) {
    throw new Error("The QA secrets registry is missing its wallets object.");
  }
  const publicKeys = [];
  for (const role of roles) {
    const wallet = registry.wallets[role];
    if (!wallet || typeof wallet.publicKey !== "string" || typeof wallet.secretKey !== "string") {
      throw new Error(`The QA secrets registry is missing role ${role}.`);
    }
    if (!StellarSdk.StrKey.isValidEd25519PublicKey(wallet.publicKey)) {
      throw new Error(`Role ${role} has an invalid public key.`);
    }
    let keypair;
    try {
      keypair = StellarSdk.Keypair.fromSecret(wallet.secretKey);
    } catch (_) {
      throw new Error(`Role ${role} has an invalid secret key.`);
    }
    if (keypair.publicKey() !== wallet.publicKey) {
      throw new Error(`Role ${role} public and secret keys do not match.`);
    }
    publicKeys.push(wallet.publicKey);
  }
  if (new Set(publicKeys).size !== 4) {
    throw new Error("QA wallet public keys must be distinct.");
  }
  return registry;
}

function assertRegisteredQaWallet(publicKey, secretFile) {
  const registry = loadQaRegistry(secretFile);
  const match = Object.entries(registry.wallets).find(([, wallet]) => wallet.publicKey === publicKey);
  if (!match) throw new Error("Unknown wallet: address is not registered in the four-wallet QA allowlist.");
  return { role:match[0], wallet:match[1], registry };
}

function assertQaTransactionAllowed(env, publicKey, secretFile) {
  const qa = validateQaEnvironment(env);
  if (!qa.ok) throw new Error(`QA operation blocked: ${qa.errors.join(" ")}`);
  return assertRegisteredQaWallet(publicKey, secretFile);
}

module.exports = {
  TESTNET_PASS_PHRASE,
  TESTNET_RPC_URL,
  TESTNET_HORIZON_URL,
  validateNetworkConfig,
  validateQaEnvironment,
  validateQaTestnetWriteEnvironment,
  loadQaRegistry,
  assertRegisteredQaWallet,
  assertQaTransactionAllowed
};
