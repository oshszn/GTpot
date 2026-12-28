const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const supabaseStore = require("./storage-supabase");

const dataFile = path.join(__dirname, "gtpot-data.json");
const AUTH_CHALLENGE_RATE_LIMIT = 10;
const AUTH_CHALLENGE_RATE_WINDOW_MS = 5 * 60 * 1000;
const MAX_EXPIRED_AUTH_RECORDS_PER_CLEANUP = 100;

function emptyData() {
  return { profiles: {}, sessions: {}, authChallenges: {}, authChallengeRateLimits: {}, authChallengeExpiryQueue: [], authChallengeRateLimitExpiryQueue: [], pots: {}, transactions: {}, notifications: {}, indexedEvents: {}, indexerCheckpoints: {}, notificationOutbox: {} };
}

function readData() {
  try {
    const data = JSON.parse(fs.readFileSync(dataFile, "utf8"));
    data.profiles ||= {};
    data.sessions ||= {};
    data.authChallenges ||= {};
    data.authChallengeRateLimits ||= {};
    data.authChallengeExpiryQueue ||= [];
    data.authChallengeRateLimitExpiryQueue ||= [];
    data.pots ||= {};
    data.transactions ||= {};
    data.notifications ||= {};
    data.indexedEvents ||= {};
    data.indexerCheckpoints ||= {};
    data.notificationOutbox ||= {};
    return data;
  } catch (_) {
    return emptyData();
  }
}

function writeData(data) {
  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  const temporaryFile = `${dataFile}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(temporaryFile, dataFile);
}

async function getProfile(address) {
  if (supabaseStore.isConfigured) return supabaseStore.getProfile(address);
  return readData().profiles[address] || null;
}

async function getOrCreateProfile(address) {
  if (supabaseStore.isConfigured) return supabaseStore.getOrCreateProfile(address);
  const data = readData();
  data.profiles[address] ||= { address, createdAt: new Date().toISOString() };
  writeData(data);
  return data.profiles[address];
}

async function createSession(address, ttlMs = 86400000, token = crypto.randomBytes(32).toString("hex")) {
  if (supabaseStore.isConfigured) return supabaseStore.createSession(address, ttlMs, token);
  const data = readData();
  data.sessions ||= {};
  const hash = sessionHash(token);
  if (data.sessions[hash] && data.sessions[hash].expiresAt > Date.now()) {
    const error = new Error("Session token already exists.");
    error.code = "SESSION_EXISTS";
    throw error;
  }
  data.sessions[hash] = { address, expiresAt: Date.now() + ttlMs };
  writeData(data);
  return token;
}

function sessionHash(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function pruneExpiredAuthRecords(records, expiryQueue, now) {
  let removed = 0;
  let processed = 0;
  while (processed < MAX_EXPIRED_AUTH_RECORDS_PER_CLEANUP &&
         expiryQueue.length &&
         expiryQueue[0].expiresAt <= now) {
    const expired = popExpiry(expiryQueue);
    processed++;
    const current = records[expired.key];
    if (current && current.expiresAt === expired.expiresAt) {
      delete records[expired.key];
      removed++;
    }
  }
  return removed;
}

function pushExpiry(expiryQueue, item) {
  let index = expiryQueue.length;
  expiryQueue.push(item);
  while (index > 0) {
    const parentIndex = Math.floor((index - 1) / 2);
    if (expiryQueue[parentIndex].expiresAt <= item.expiresAt) break;
    expiryQueue[index] = expiryQueue[parentIndex];
    index = parentIndex;
  }
  expiryQueue[index] = item;
}

function popExpiry(expiryQueue) {
  const earliest = expiryQueue[0];
  const last = expiryQueue.pop();
  if (expiryQueue.length === 0) return earliest;

  let index = 0;
  while (true) {
    let childIndex = (index * 2) + 1;
    if (childIndex >= expiryQueue.length) break;
    if (childIndex + 1 < expiryQueue.length &&
        expiryQueue[childIndex + 1].expiresAt < expiryQueue[childIndex].expiresAt) {
      childIndex++;
    }
    if (last.expiresAt <= expiryQueue[childIndex].expiresAt) break;
    expiryQueue[index] = expiryQueue[childIndex];
    index = childIndex;
  }
  expiryQueue[index] = last;
  return earliest;
}

async function getSessionAddress(token) {
  if (supabaseStore.isConfigured) return supabaseStore.getSessionAddress(token);
  if (!token) return null;
  const data = readData();
  const session = data.sessions[sessionHash(token)];
  if (!session || session.expiresAt <= Date.now()) return null;
  return session.address;
}

async function createAuthChallenge(flowToken, address, transaction, expiresAt) {
  if (supabaseStore.isConfigured) {
    return supabaseStore.createAuthChallenge(flowToken, address, transaction, expiresAt);
  }
  const data = readData();
  pruneExpiredAuthRecords(data.authChallenges, data.authChallengeExpiryQueue, Date.now());
  const key = `${sessionHash(flowToken)}:${address}`;
  data.authChallenges[key] = { transaction, expiresAt };
  pushExpiry(data.authChallengeExpiryQueue, { key, expiresAt });
  writeData(data);
  return true;
}

async function consumeAuthChallengeRateLimit(clientHash) {
  if (supabaseStore.isConfigured) {
    return supabaseStore.consumeAuthChallengeRateLimit(clientHash);
  }
  const data = readData();
  const now = Date.now();
  pruneExpiredAuthRecords(data.authChallenges, data.authChallengeExpiryQueue, now);
  pruneExpiredAuthRecords(data.authChallengeRateLimits, data.authChallengeRateLimitExpiryQueue, now);

  let bucket = data.authChallengeRateLimits[clientHash];
  if (!bucket || bucket.windowStartedAt <= now - AUTH_CHALLENGE_RATE_WINDOW_MS) {
    bucket = {
      windowStartedAt:now,
      requestCount:0,
      expiresAt:now + AUTH_CHALLENGE_RATE_WINDOW_MS * 2
    };
    pushExpiry(data.authChallengeRateLimitExpiryQueue, {
      key:clientHash,
      expiresAt:bucket.expiresAt
    });
  }
  if (bucket.requestCount >= AUTH_CHALLENGE_RATE_LIMIT) {
    data.authChallengeRateLimits[clientHash] = bucket;
    writeData(data);
    return false;
  }
  bucket.requestCount++;
  data.authChallengeRateLimits[clientHash] = bucket;
  writeData(data);
  return true;
}

async function consumeAuthChallenge(flowToken, address) {
  if (supabaseStore.isConfigured) {
    return supabaseStore.consumeAuthChallenge(flowToken, address);
  }
  const data = readData();
  const key = `${sessionHash(flowToken)}:${address}`;
  const challenge = data.authChallenges[key];
  if (!challenge) return null;
  delete data.authChallenges[key];
  writeData(data);
  return challenge;
}

async function deleteSession(token) {
  if (supabaseStore.isConfigured) return supabaseStore.deleteSession(token);
  if (!token) return;
  const data = readData();
  delete data.sessions[sessionHash(token)];
  writeData(data);
}

async function recordLegalAcceptance(record) {
  if (supabaseStore.isConfigured) return supabaseStore.recordLegalAcceptance(record);
  const data = readData();
  data.legal_acceptances ||= [];
  const acceptance = {
    walletAddress: record.walletAddress,
    potId: record.potId || null,
    termsVersion: record.termsVersion,
    riskVersion: record.riskVersion,
    privacyVersion: record.privacyVersion,
    context: record.context || "join_pot",
    acceptedAt: new Date().toISOString()
  };
  data.legal_acceptances.push(acceptance);
  writeData(data);
  return acceptance;
}

async function listPots(address) {
  if (supabaseStore.isConfigured) return supabaseStore.listPots(address);
  const data = readData();
  return Object.values(data.pots).filter(pot => pot.ownerAddress === address ||
    (pot.members || []).includes(address));
}

async function getPot(potId) {
  if (supabaseStore.isConfigured) return supabaseStore.getPot(potId);
  return readData().pots[potId] || null;
}

async function upsertPot(pot) {
  if (supabaseStore.isConfigured) return supabaseStore.upsertPot(pot);
  const data = readData();
  data.pots[pot.potId] = { ...readData().pots[pot.potId], ...pot, updatedAt: new Date().toISOString() };
  writeData(data);
  return data.pots[pot.potId];
}

async function recordTransaction(transaction) {
  if (supabaseStore.isConfigured) return supabaseStore.recordTransaction(transaction);
  const data = readData();
  data.transactions[transaction.id] = {
    ...transaction,
    updatedAt: new Date().toISOString()
  };
  writeData(data);
  return data.transactions[transaction.id];
}

async function claimTransactionSubmission(id, walletAddress, hash) {
  if (supabaseStore.isConfigured) {
    return supabaseStore.claimTransactionSubmission(id, walletAddress, hash);
  }
  const data = readData();
  const transaction = data.transactions[id];
  if (!transaction || transaction.walletAddress !== walletAddress ||
      transaction.status !== "Prepared" || transaction.hash) {
    return null;
  }
  const claimed = {
    ...transaction,
    status:"Submitting",
    hash,
    updatedAt:new Date().toISOString()
  };
  data.transactions[id] = claimed;
  writeData(data);
  return claimed;
}

async function getTransaction(id) {
  if (supabaseStore.isConfigured) return supabaseStore.getTransaction(id);
  return readData().transactions[id] || null;
}

async function listTransactions(walletAddress, potId = null, limit = 50) {
  if (supabaseStore.isConfigured) return supabaseStore.listTransactions(walletAddress, potId, limit);
  return Object.values(readData().transactions)
    .filter(transaction => transaction.walletAddress === walletAddress &&
      (!potId || transaction.potId === potId))
    .sort((left, right) => String(right.updatedAt || right.createdAt || "")
      .localeCompare(String(left.updatedAt || left.createdAt || "")))
    .slice(0, limit);
}

async function listPotTransactions(potId, limit = 1000) {
  if (supabaseStore.isConfigured) return supabaseStore.listPotTransactions(potId, limit);
  return Object.values(readData().transactions || {})
    .filter(transaction => transaction.potId === potId)
    .sort((left, right) => String(left.createdAt || "").localeCompare(String(right.createdAt || "")))
    .slice(0, limit);
}

async function recordNotification(notification) {
  if (supabaseStore.isConfigured) return supabaseStore.recordNotification(notification);
  const data = readData();
  const id = notification.id || crypto.randomUUID();
  data.notifications[id] ||= {
    ...notification,
    id,
    read:false,
    createdAt:new Date().toISOString()
  };
  writeData(data);
  return data.notifications[id];
}

async function getIndexerCheckpoint(networkId, contractId) {
  if (supabaseStore.isConfigured) return supabaseStore.getIndexerCheckpoint(networkId, contractId);
  return readData().indexerCheckpoints[`${networkId}:${contractId}`] || null;
}

async function getIndexerWorkerLease(networkId, contractId, now) {
  if (!supabaseStore.isConfigured) return null;
  return supabaseStore.getIndexerWorkerLease(networkId, contractId, now);
}

async function acquireIndexerWorkerLease(networkId, contractId, ownerId, options) {
  if (!supabaseStore.isConfigured) {
    throw new Error("Shared Supabase storage is required for indexer worker leases.");
  }
  return supabaseStore.acquireIndexerWorkerLease(networkId, contractId, ownerId, options);
}

async function renewIndexerWorkerLease(networkId, contractId, ownerId, cursor, update, options) {
  if (!supabaseStore.isConfigured) {
    throw new Error("Shared Supabase storage is required for indexer worker leases.");
  }
  return supabaseStore.renewIndexerWorkerLease(networkId, contractId, ownerId, cursor, update, options);
}

async function releaseIndexerWorkerLease(networkId, contractId, ownerId, cursor, options) {
  if (!supabaseStore.isConfigured) return false;
  return supabaseStore.releaseIndexerWorkerLease(networkId, contractId, ownerId, cursor, options);
}

async function saveIndexerCheckpoint(checkpoint) {
  if (supabaseStore.isConfigured) return supabaseStore.saveIndexerCheckpoint(checkpoint);
  const data = readData();
  data.indexerCheckpoints[`${checkpoint.networkId}:${checkpoint.contractId}`] = checkpoint;
  writeData(data);
  return checkpoint;
}

async function recordIndexedEvent(event) {
  if (supabaseStore.isConfigured) return supabaseStore.recordIndexedEvent(event);
  return (await recordIndexedEvents([event])) > 0;
}

async function recordIndexedEvents(events) {
  if (supabaseStore.isConfigured) return supabaseStore.recordIndexedEvents(events);
  const data = readData();
  let inserted = 0;
  for (const event of events) {
    if (data.indexedEvents[event.eventId]) continue;
    data.indexedEvents[event.eventId] = event;
    inserted++;
  }
  if (inserted) writeData(data);
  return inserted;
}

async function listIndexedEventsByHashes(hashes) {
  if (supabaseStore.isConfigured) return supabaseStore.listIndexedEventsByHashes(hashes);
  const wanted = new Set((hashes || []).filter(hash =>
    typeof hash === "string" && hash.length > 0));
  return Object.values(readData().indexedEvents || {})
    .filter(event => wanted.has(event.txHash))
    .map(event => ({
      eventId:event.eventId,
      ledger:event.ledger,
      txHash:event.txHash
    }));
}

async function listIndexerWalletAddresses() {
  if (supabaseStore.isConfigured) return supabaseStore.listIndexerWalletAddresses();
  return [...new Set(Object.values(readData().transactions || {})
    .map(transaction => transaction.walletAddress)
    .filter(address => typeof address === "string" && address.length > 0))].sort();
}

async function enqueueNotification(notification) {
  if (supabaseStore.isConfigured) return supabaseStore.enqueueNotification(notification);
  const data = readData();
  if (!data.notificationOutbox[notification.id]) {
    data.notificationOutbox[notification.id] = { ...notification, status:"pending", attempts:0 };
  }
  writeData(data);
  return data.notificationOutbox[notification.id];
}

async function listPendingNotifications(limit = 20) {
  if (supabaseStore.isConfigured) return supabaseStore.listPendingNotifications(limit);
  const data = readData();
  return Object.values(data.notificationOutbox).filter(item => item.status === "pending").slice(0, limit);
}

async function updateNotificationOutbox(id, update) {
  if (supabaseStore.isConfigured) return supabaseStore.updateNotificationOutbox(id, update);
  const data = readData();
  if (!data.notificationOutbox[id]) return null;
  data.notificationOutbox[id] = { ...data.notificationOutbox[id], ...update };
  writeData(data);
  return data.notificationOutbox[id];
}

async function listNotifications(address, limit = 50) {
  if (supabaseStore.isConfigured) return supabaseStore.listNotifications(address, limit);
  const data = readData();
  const notifications = Object.entries(data.notifications)
    .map(([id, item]) => ({ id, ...item }))
    .filter(item => item.walletAddress === address)
    .sort((a,b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, limit);
  return notifications;
}

async function markNotificationRead(address, id) {
  if (supabaseStore.isConfigured) return supabaseStore.markNotificationRead(address, id);
  const data = readData();
  if (!data.notifications[id] || data.notifications[id].walletAddress !== address) return null;
  data.notifications[id].read = true;
  writeData(data);
  return data.notifications[id];
}

module.exports = {
  isSupabaseConfigured:supabaseStore.isConfigured,
  readData,
  getProfile,
  getOrCreateProfile,
  createSession,
  getSessionAddress,
  createAuthChallenge,
  consumeAuthChallengeRateLimit,
  consumeAuthChallenge,
  deleteSession,
  recordLegalAcceptance,
  listPots,
  getPot,
  upsertPot,
  recordTransaction,
  claimTransactionSubmission,
  getTransaction,
  listTransactions,
  listPotTransactions,
  recordNotification,
  getIndexerCheckpoint,
  getIndexerWorkerLease,
  acquireIndexerWorkerLease,
  renewIndexerWorkerLease,
  releaseIndexerWorkerLease,
  saveIndexerCheckpoint,
  recordIndexedEvent,
  listIndexedEventsByHashes,
  enqueueNotification,
  listPendingNotifications,
  updateNotificationOutbox,
  listNotifications,
  pruneExpiredAuthRecords,
  pushExpiry,
  markNotificationRead,
  recordIndexedEvents,
  listIndexerWalletAddresses
};
