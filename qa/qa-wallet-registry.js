const fs = require("node:fs");
const path = require("node:path");
const StellarSdk = require("@stellar/stellar-sdk");

const SECRET_FILE = path.join(process.cwd(), ".gtpot-qa-secrets.local.json");
const PUBLIC_FILE = path.join(process.cwd(), "qa", "gtpot-qa-wallets.json");
const ROLES = ["CREATOR", "CURATOR", "MEMBER_2", "MEMBER_3"];

function validateRegistry(registry) {
  if (!registry || registry.network !== "TESTNET") {
    throw new Error("QA registry network must be TESTNET.");
  }
  if (!registry.wallets || typeof registry.wallets !== "object" || Array.isArray(registry.wallets)) {
    throw new Error("QA registry wallets must be an object.");
  }
  if (Object.keys(registry.wallets).join("|") !== ROLES.join("|")) {
    throw new Error("QA registry must contain exactly CREATOR, CURATOR, MEMBER_2 and MEMBER_3.");
  }
  const publicKeys = [];
  for (const role of ROLES) {
    const wallet = registry.wallets[role];
    if (!wallet || typeof wallet.publicKey !== "string" || typeof wallet.secretKey !== "string") {
      throw new Error(`QA wallet role ${role} is incomplete.`);
    }
    if (!StellarSdk.StrKey.isValidEd25519PublicKey(wallet.publicKey)) {
      throw new Error(`QA wallet role ${role} has an invalid public key.`);
    }
    let keypair;
    try { keypair = StellarSdk.Keypair.fromSecret(wallet.secretKey); }
    catch (_) { throw new Error(`QA wallet role ${role} has an invalid secret key.`); }
    if (keypair.publicKey() !== wallet.publicKey) {
      throw new Error(`QA wallet role ${role} public and secret keys do not match.`);
    }
    publicKeys.push(wallet.publicKey);
  }
  if (new Set(publicKeys).size !== 4) throw new Error("QA wallet public keys must be distinct.");
  return registry;
}

function readRegistry(secretFile = SECRET_FILE) {
  if (!fs.existsSync(secretFile)) return null;
  let registry;
  try { registry = JSON.parse(fs.readFileSync(secretFile, "utf8")); }
  catch (_) { throw new Error("Existing QA secrets file is invalid JSON and was preserved without modification."); }
  return validateRegistry(registry);
}

function publicRegistry(registry) {
  return {
    network:"TESTNET",
    passphrase:StellarSdk.Networks.TESTNET,
    rpcUrl:"https://soroban-testnet.stellar.org",
    horizonUrl:"https://horizon-testnet.stellar.org",
    wallets:Object.fromEntries(ROLES.map(role => [role, {
      publicKey:registry.wallets[role].publicKey,
      role
    }]))
  };
}

function writeRegistries(registry, secretFile = SECRET_FILE, publicFile = PUBLIC_FILE) {
  validateRegistry(registry);
  fs.mkdirSync(path.dirname(secretFile), { recursive:true });
  fs.writeFileSync(secretFile, JSON.stringify(registry, null, 2), { encoding:"utf8", mode:0o600 });
  try { fs.chmodSync(secretFile, 0o600); } catch (_) {}
  fs.mkdirSync(path.dirname(publicFile), { recursive:true });
  fs.writeFileSync(publicFile, JSON.stringify(publicRegistry(registry), null, 2), "utf8");
  return registry;
}

function ensureRegistry() {
  const existing = readRegistry();
  if (existing) return { registry:existing, created:false };
  const wallets = {};
  for (const role of ROLES) {
    const keypair = StellarSdk.Keypair.random();
    wallets[role] = { publicKey:keypair.publicKey(), secretKey:keypair.secret() };
  }
  const registry = {
    network:"TESTNET",
    passphrase:StellarSdk.Networks.TESTNET,
    rpcUrl:"https://soroban-testnet.stellar.org",
    horizonUrl:"https://horizon-testnet.stellar.org",
    wallets
  };
  writeRegistries(registry);
  return { registry, created:true };
}

module.exports = {
  SECRET_FILE,
  PUBLIC_FILE,
  ROLES,
  validateRegistry,
  readRegistry,
  publicRegistry,
  writeRegistries,
  ensureRegistry
};
