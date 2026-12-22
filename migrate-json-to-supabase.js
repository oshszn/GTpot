require("dotenv").config({ path: require("path").join(__dirname, ".env.local") });
const fs = require("fs");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");

const source = path.join(__dirname, "gtpot-data.json");
const url = process.env.SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

if (!url || !secretKey) {
  console.error("SUPABASE_URL and SUPABASE_SECRET_KEY are required.");
  process.exit(1);
}

async function migrate() {
  let data = { profiles: {}, sessions: {} };
  if (fs.existsSync(source)) {
    data = JSON.parse(fs.readFileSync(source, "utf8"));
  }

  const supabase = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });

  const profileAddresses = Object.keys(data.profiles || {});
  const sessionEntries = Object.entries(data.sessions || {});

  if (profileAddresses.length) {
    const { error } = await supabase
      .from("gtpot_profiles")
      .upsert(profileAddresses.map(address => ({
        wallet_address: address,
        created_at: data.profiles[address]?.createdAt || new Date().toISOString()
      })), { onConflict: "wallet_address" });
    if (error) throw error;
  }

  if (sessionEntries.length) {
    const { error } = await supabase
      .from("gtpot_sessions")
      .upsert(sessionEntries.map(([sessionHash, session]) => ({
        session_hash: sessionHash,
        wallet_address: session.address,
        expires_at: new Date(session.expiresAt).toISOString()
      })), { onConflict: "session_hash" });
    if (error) throw error;
  }

  console.log(`Migrated ${profileAddresses.length} profiles and ${sessionEntries.length} sessions.`);
}

migrate().catch(error => {
  console.error("Migration failed:", error.message || error);
  process.exit(1);
});
