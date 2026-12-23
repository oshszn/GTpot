const { createClient } = require("@supabase/supabase-js");
const crypto = require("node:crypto");

const url = process.env.SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

function createSupabaseStore() {
  if (!url || !secretKey) return null;
  if (!url.startsWith("https://") || !secretKey.startsWith("sb_secret_")) return null;
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
}

const supabase = createSupabaseStore();

async function getProfile(address) {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("gtpot_profiles")
    .select("wallet_address,created_at,updated_at")
    .eq("wallet_address", address)
    .maybeSingle();
  if (error) throw error;
  return data ? { address: data.wallet_address, createdAt: data.created_at } : null;
}

async function getOrCreateProfile(address) {
  if (!supabase) return null;
  const existing = await getProfile(address);
  if (existing) return existing;
  const { data, error } = await supabase
    .from("gtpot_profiles")
    .insert({ wallet_address: address })
    .select("wallet_address,created_at")
    .single();
  if (error) {
    if (error.code === "23505") return getProfile(address);
    throw error;
  }
  return { address: data.wallet_address, createdAt: data.created_at };
}

async function createSession(address, ttlMs = 86400000, token = crypto.randomBytes(32).toString("hex")) {
  if (!supabase) return null;
  const sessionHash = crypto.createHash("sha256").update(token).digest("hex");
  const { error } = await supabase
    .from("gtpot_sessions")
    .insert({
      session_hash: sessionHash,
      wallet_address: address,
      expires_at: new Date(Date.now() + ttlMs).toISOString()
    });
  if (error) throw error;
  return token;
}

async function getSessionAddress(token) {
  if (!supabase || !token) return null;
  const crypto = require("crypto");
  const sessionHash = crypto.createHash("sha256").update(token).digest("hex");
  const { data, error } = await supabase
    .from("gtpot_sessions")
    .select("wallet_address,expires_at")
    .eq("session_hash", sessionHash)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  if (new Date(data.expires_at).getTime() <= Date.now()) {
    await supabase
      .from("gtpot_sessions")
      .delete()
      .eq("session_hash", sessionHash);
    return null;
  }
  return data.wallet_address;
}

async function deleteSession(token) {
  if (!supabase || !token) return;
  const crypto = require("crypto");
  const sessionHash = crypto.createHash("sha256").update(token).digest("hex");
  const { error } = await supabase
    .from("gtpot_sessions")
    .delete()
    .eq("session_hash", sessionHash);
  if (error) throw error;
}

async function recordLegalAcceptance(record) {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("gtpot_legal_acceptances")
    .insert({
      wallet_address: record.walletAddress,
      pot_id: record.potId || null,
      terms_version: record.termsVersion,
      risk_disclosure_version: record.riskVersion,
      privacy_policy_version: record.privacyVersion,
      context: record.context || "join_pot"
    })
    .select("id,wallet_address,pot_id,terms_version,risk_disclosure_version,privacy_policy_version,accepted_at,context")
    .single();
  if (error) throw error;
  return data;
}

module.exports = {
  isConfigured: Boolean(supabase),
  getProfile,
  getOrCreateProfile,
  createSession,
  getSessionAddress,
  deleteSession,
  recordLegalAcceptance
};
