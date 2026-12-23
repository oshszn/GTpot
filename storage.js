const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const supabaseStore = require("./storage-supabase");

const dataFile = path.join(__dirname, "gtpot-data.json");

function emptyData() {
  return { profiles: {}, sessions: {} };
}

function readData() {
  try {
    const data = JSON.parse(fs.readFileSync(dataFile, "utf8"));
    data.profiles ||= {};
    data.sessions ||= {};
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

async function getSessionAddress(token) {
  if (supabaseStore.isConfigured) return supabaseStore.getSessionAddress(token);
  if (!token) return null;
  const data = readData();
  const session = data.sessions[sessionHash(token)];
  if (!session || session.expiresAt <= Date.now()) return null;
  return session.address;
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

module.exports = {
  readData,
  getProfile,
  getOrCreateProfile,
  createSession,
  getSessionAddress,
  deleteSession,
  recordLegalAcceptance
};
