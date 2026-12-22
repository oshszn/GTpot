const { createClient } = require("@supabase/supabase-js");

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

async function createSession(address, ttlMs = 86400000) {
  if (!supabase) return null;
  const crypto = require("crypto");
  const token = crypto.randomBytes(32).toString("hex");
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

module.exports = {
  isConfigured: Boolean(supabase),
  getProfile,
  getOrCreateProfile,
  createSession,
  getSessionAddress,
  deleteSession
};
