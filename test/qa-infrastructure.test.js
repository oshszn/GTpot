const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const StellarSdk = require("@stellar/stellar-sdk");
const {
  validateNetworkConfig,
  validateQaEnvironment,
  validateQaTestnetWriteEnvironment,
  assertRegisteredQaWallet
} = require("../qa/qa-network-safety");
const {
  ROLES,
  validateRegistry,
  publicRegistry,
  writeRegistries
} = require("../qa/qa-wallet-registry");

function validRegistry() {
  const wallets = {};
  for (const role of ROLES) {
    const keypair = StellarSdk.Keypair.random();
    wallets[role] = { publicKey:keypair.publicKey(), secretKey:keypair.secret() };
  }
  return {
    network:"TESTNET",
    passphrase:StellarSdk.Networks.TESTNET,
    rpcUrl:"https://soroban-testnet.stellar.org",
    horizonUrl:"https://horizon-testnet.stellar.org",
    wallets
  };
}

test("four-wallet registry structure is exact", () => {
  const registry = validRegistry();
  assert.doesNotThrow(() => validateRegistry(registry));
  assert.equal(Object.keys(registry.wallets).length, 4);
  assert.equal(new Set(Object.values(registry.wallets).map(wallet => wallet.publicKey)).size, 4);
});

test("duplicate public keys and invalid roles are rejected", () => {
  const registry = validRegistry();
  registry.wallets.MEMBER_3.publicKey = registry.wallets.CREATOR.publicKey;
  registry.wallets.MEMBER_3.secretKey = registry.wallets.CREATOR.secretKey;
  assert.throws(() => validateRegistry(registry), /distinct/);

  const invalid = validRegistry();
  invalid.wallets.EXTRA = invalid.wallets.CREATOR;
  assert.throws(() => validateRegistry(invalid), /exactly/);
});

test("missing and mismatched wallet credentials are rejected", () => {
  const registry = validRegistry();
  delete registry.wallets.CURATOR.secretKey;
  assert.throws(() => validateRegistry(registry), /incomplete/);

  const mismatched = validRegistry();
  mismatched.wallets.CURATOR.secretKey = mismatched.wallets.CREATOR.secretKey;
  assert.throws(() => validateRegistry(mismatched), /do not match/);
});

test("public registry never exposes secret keys", () => {
  const registry = validRegistry();
  const publicValue = JSON.stringify(publicRegistry(registry));
  assert.doesNotMatch(publicValue, /S[A-Z0-9]{55}/);
  assert.equal(Object.values(JSON.parse(publicValue).wallets).length, 4);
});

test("secret file is created with restrictive permissions and public file excludes secrets", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gtpot-qa-"));
  const secretFile = path.join(dir, ".gtpot-qa-secrets.local.json");
  const publicFile = path.join(dir, "gtpot-qa-wallets.json");
  const registry = validRegistry();
  writeRegistries(registry, secretFile, publicFile);
  assert.equal(fs.existsSync(secretFile), true);
  const publicValue = fs.readFileSync(publicFile, "utf8");
  assert.doesNotMatch(publicValue, /secretKey/);
  if (process.platform !== "win32") {
    assert.equal(fs.statSync(secretFile).mode & 0o777, 0o600);
  }
});

test("mainnet passphrase and known mainnet endpoints are rejected", () => {
  assert.equal(validateNetworkConfig({
    GTPOT_STELLAR_NETWORK:"mainnet",
    GTPOT_TESTNET_NETWORK_PASSPHRASE:StellarSdk.Networks.PUBLIC,
    GTPOT_TESTNET_RPC_URL:"https://soroban-rpc.mainnet.stellar.org",
    GTPOT_TESTNET_HORIZON_URL:"https://horizon.stellar.org"
  }).ok, false);
  assert.equal(validateNetworkConfig({
    GTPOT_STELLAR_NETWORK:"testnet",
    GTPOT_TESTNET_NETWORK_PASSPHRASE:"Test SDF Network ; September 2015",
    GTPOT_TESTNET_RPC_URL:"https://horizon.stellar.org",
    GTPOT_TESTNET_HORIZON_URL:"https://horizon-testnet.stellar.org"
  }).ok, false);
});

test("incorrect passphrase and missing QA mode are rejected", () => {
  assert.equal(validateNetworkConfig({
    GTPOT_STELLAR_NETWORK:"testnet",
    GTPOT_TESTNET_NETWORK_PASSPHRASE:"Public Global Stellar Network ; September 2015"
  }).ok, false);
  assert.equal(validateQaEnvironment({
    GTPOT_STELLAR_NETWORK:"testnet",
    GTPOT_QA_MODE:"false"
  }).ok, false);
});

test("production and unknown-wallet operations are rejected", () => {
  assert.equal(validateQaEnvironment({
    NODE_ENV:"production",
    GTPOT_STELLAR_NETWORK:"testnet",
    GTPOT_QA_MODE:"true"
  }).ok, false);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gtpot-qa-"));
  const secretFile = path.join(dir, ".gtpot-qa-secrets.local.json");
  const registry = validRegistry();
  writeRegistries(registry, secretFile, path.join(dir, "public.json"));
  assert.doesNotThrow(() => assertRegisteredQaWallet(registry.wallets.CREATOR.publicKey, secretFile));
  const unknown = StellarSdk.Keypair.random().publicKey();
  assert.throws(() => assertRegisteredQaWallet(unknown, secretFile), /allowlist/);
});

test("existing valid QA registry is preserved rather than regenerated", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gtpot-qa-"));
  const secretFile = path.join(dir, ".gtpot-qa-secrets.local.json");
  const registry = validRegistry();
  writeRegistries(registry, secretFile, path.join(dir, "public.json"));
  const before = fs.readFileSync(secretFile, "utf8");
  const reread = require("../qa/qa-wallet-registry").readRegistry(secretFile);
  assert.deepEqual(reread.wallets.CREATOR, registry.wallets.CREATOR);
  assert.equal(fs.readFileSync(secretFile, "utf8"), before);
});

test("Phase 3 Testnet writes require both write guard and explicit authorization", () => {
  const base = {
    GTPOT_STELLAR_NETWORK:"testnet",
    GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org",
    GTPOT_TESTNET_HORIZON_URL:"https://horizon-testnet.stellar.org",
    GTPOT_TESTNET_NETWORK_PASSPHRASE:StellarSdk.Networks.TESTNET,
    GTPOT_QA_MODE:"true",
    NODE_ENV:"development"
  };
  assert.equal(validateQaTestnetWriteEnvironment(base).ok, false);
  assert.equal(validateQaTestnetWriteEnvironment({
    ...base,
    GTPOT_QA_ALLOW_TESTNET_WRITES:"true"
  }).ok, false);
  assert.equal(validateQaTestnetWriteEnvironment({
    ...base,
    GTPOT_QA_ALLOW_TESTNET_WRITES:"true",
    GTPOT_QA_PHASE3_AUTHORIZED:"true"
  }).ok, true);
});
