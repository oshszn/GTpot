require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env.local") });
const crypto = require("node:crypto");
const StellarSdk = require("@stellar/stellar-sdk");
const { createServer, getRuntimeConfig } = require("../server");
const { getContractConfig } = require("../contract-config");
const { SorobanAdapter } = require("../soroban-adapter");
const { validateNetworkConfig } = require("./qa-network-safety");

const publicRegistry = require("./gtpot-qa-wallets.json");
const TESTNET = StellarSdk.Networks.TESTNET;
const roles = ["CREATOR", "CURATOR", "MEMBER_2", "MEMBER_3"];
const addresses = roles.map(role => publicRegistry.wallets[role].publicKey);

function createMemoryStore() {
  const profiles = new Map();
  const sessions = new Map();
  const pots = new Map();
  const transactions = new Map();
  const notifications = new Map();
  const checkpoints = new Map();
  const legalAcceptances = [];
  const indexedEvents = new Map();

  for (const potId of ["POT-4D28E9B9", "POT-43F054BA"]) {
    pots.set(potId, {
      potId,
      name: `Completed QA Pot ${potId.slice(-4)}`,
      ownerAddress: addresses[0],
      members: addresses,
      targetCount: 4,
      fixedContribution: "10000000",
      status: "Completed",
      onChain: true
    });
  }

  for (let index = 0; index < addresses.length; index++) {
    const id = `phase4-notification-${roles[index].toLowerCase()}`;
    notifications.set(id, {
      id,
      walletAddress: addresses[index],
      title: "Phase 4 test notification",
      body: `This local QA notification is addressed to ${roles[index]}.`,
      read: false,
      createdAt: new Date().toISOString()
    });
  }

  return {
    async getProfile(address) { return profiles.get(address) || null; },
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
    async getSessionAddress(token) { return sessions.get(token) || null; },
    async deleteSession(token) { sessions.delete(token); },
    async recordLegalAcceptance(record) {
      const saved = { ...record, acceptedAt: new Date().toISOString() };
      legalAcceptances.push(saved);
      return saved;
    },
    async listPots(address) {
      return [...pots.values()].filter(pot =>
        pot.ownerAddress === address || pot.members.includes(address));
    },
    async getPot(potId) { return pots.get(potId) || null; },
    async upsertPot(pot) {
      const saved = { ...pots.get(pot.potId), ...pot, updatedAt: new Date().toISOString() };
      pots.set(pot.potId, saved);
      return saved;
    },
    async recordTransaction(transaction) {
      const saved = { ...transactions.get(transaction.id), ...transaction };
      transactions.set(transaction.id, saved);
      return saved;
    },
    async claimTransactionSubmission(id, walletAddress, hash) {
      const transaction = transactions.get(id);
      if (!transaction || transaction.walletAddress !== walletAddress ||
          transaction.status !== "Prepared" || transaction.hash) return null;
      const saved = { ...transaction, status: "Submitting", hash };
      transactions.set(id, saved);
      return saved;
    },
    async getTransaction(id) { return transactions.get(id) || null; },
    async listTransactions(address, potId, limit) {
      return [...transactions.values()]
        .filter(item => item.walletAddress === address && (!potId || item.potId === potId))
        .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))
        .slice(0, limit);
    },
    async listNotifications(address) {
      return [...notifications.values()].filter(item => item.walletAddress === address);
    },
    async markNotificationRead(address, id) {
      const notification = notifications.get(id);
      if (!notification || notification.walletAddress !== address) return null;
      const saved = { ...notification, read: true };
      notifications.set(id, saved);
      return saved;
    },
    async getIndexerCheckpoint(networkId, contractId) {
      return checkpoints.get(`${networkId}:${contractId}`) || null;
    },
    async saveIndexerCheckpoint(checkpoint) {
      checkpoints.set(`${checkpoint.networkId}:${checkpoint.contractId}`, checkpoint);
      return checkpoint;
    },
    async recordIndexedEvent(event) {
      if (indexedEvents.has(event.eventId)) return false;
      indexedEvents.set(event.eventId, event);
      return true;
    },
    async enqueueNotification(notification) { return notification; },
    async listPendingNotifications() { return []; },
    async updateNotificationOutbox() { return null; },
    async recordNotification(notification) { return notification; }
  };
}

function createReadOnlyAdapter(config) {
  const adapter = new SorobanAdapter(config);
  adapter.send = async () => {
    throw new Error("Phase 4 read-only harness blocked Testnet transaction submission.");
  };
  adapter.getTransaction = async () => ({ status: "NOT_FOUND" });
  return adapter;
}

function main() {
  const network = validateNetworkConfig(process.env);
  if (!network.ok) throw new Error("Phase 4 browser harness requires validated Stellar Testnet configuration.");
  const contractConfig = getContractConfig(process.env);
  if (contractConfig.networkId !== "testnet" || contractConfig.passphrase !== TESTNET) {
    throw new Error("Phase 4 browser harness refuses non-Testnet contract configuration.");
  }
  process.env.HOST = "127.0.0.1";
  process.env.PORT = "4174";
  const config = getRuntimeConfig(process.env, false);
  if (config.production || config.port !== 4174) {
    throw new Error("Phase 4 browser harness requires its isolated local development port.");
  }
  const server = createServer({
    config,
    store: createMemoryStore(),
    serverKeypair: StellarSdk.Keypair.random(),
    adapterFactory: createReadOnlyAdapter
  });
  server.listen(config.port, config.host, () => {
    console.log("GTpot Phase 4 read-only browser harness listening on 127.0.0.1:4174.");
  });
  const close = () => server.close(() => process.exit(0));
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
}

if (require.main === module) {
  main();
}

module.exports = { createMemoryStore, createReadOnlyAdapter };
