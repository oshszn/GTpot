const { createClient } = require("@supabase/supabase-js");
const crypto = require("node:crypto");

const url = process.env.SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

function mapPotRow(row) {
  if (!row) return null;
  return {
    potId:row.pot_id,
    name:row.name,
    ownerAddress:row.owner_address,
    members:row.members || [],
    status:row.status,
    targetCount:row.target_count,
    fixedContribution:row.fixed_contribution,
    contributionFrequency:row.contribution_frequency,
    scheduleAnchorRound:row.schedule_anchor_round,
    scheduleAnchorAt:row.schedule_anchor_at,
    onChain:row.on_chain,
    createdAt:row.created_at,
    updatedAt:row.updated_at
  };
}

function mapTransactionRow(row) {
  if (!row) return null;
  return {
    id:row.id,
    walletAddress:row.wallet_address,
    potId:row.pot_id,
    method:row.method,
    status:row.status,
    hash:row.hash,
    xdr:row.xdr,
    createdAt:row.created_at,
    updatedAt:row.updated_at
  };
}

function mapIndexedEventRow(row) {
  if (!row) return null;
  return {
    eventId:row.event_id,
    ledger:row.ledger,
    txHash:row.tx_hash
  };
}

function createSupabaseStore() {
  if (!url || !secretKey) return null;
  if (!url.startsWith("https://") || !secretKey.startsWith("sb_secret_")) return null;
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
}

const supabase = createSupabaseStore();

function createAuthChallengeRepository(client) {
  function hashFlowToken(flowToken) {
    return crypto.createHash("sha256").update(flowToken).digest("hex");
  }

  return {
    async createAuthChallenge(flowToken, address, transaction, expiresAt) {
      if (!client) return null;
      const { error } = await client
        .from("gtpot_auth_challenges")
        .upsert({
          flow_token_hash:hashFlowToken(flowToken),
          wallet_address:address,
          challenge_transaction:transaction,
          expires_at:new Date(expiresAt).toISOString()
        }, { onConflict:"flow_token_hash,wallet_address" });
      if (error) throw error;
      return true;
    },
    async consumeAuthChallengeRateLimit(clientHash) {
      if (!client) return null;
      const { data, error } = await client.rpc(
        "gtpot_consume_auth_challenge_rate_limit",
        { p_client_hash:clientHash }
      );
      if (error) throw error;
      return data === true;
    },
    async consumeAuthChallenge(flowToken, address) {
      if (!client) return null;
      const { data, error } = await client
        .from("gtpot_auth_challenges")
        .delete()
        .eq("flow_token_hash", hashFlowToken(flowToken))
        .eq("wallet_address", address)
        .select("challenge_transaction,expires_at")
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return {
        transaction:data.challenge_transaction,
        expiresAt:Date.parse(data.expires_at)
      };
    }
  };
}

const authChallengeRepository = createAuthChallengeRepository(supabase);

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

async function listPots(address) {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("gtpot_pots")
    .select("*")
    .or(`owner_address.eq.${address},members.cs.{${address}}`);
  if (error) throw error;
  return (data || []).map(mapPotRow);
}

async function getPot(potId) {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("gtpot_pots")
    .select("*")
    .eq("pot_id", potId)
    .maybeSingle();
  if (error) throw error;
  return mapPotRow(data);
}

async function upsertPot(pot) {
  if (!supabase) return pot;
  const { data, error } = await supabase
    .from("gtpot_pots")
    .upsert({
      pot_id: pot.potId || pot.pot_id,
      name: pot.name,
      owner_address: pot.ownerAddress || pot.owner_address,
      members: pot.members || [],
      status: pot.status || "Awaiting members",
      target_count: pot.targetCount ?? pot.target_count ?? null,
      fixed_contribution: pot.fixedContribution ?? pot.fixed_contribution ?? null,
      contribution_frequency: pot.contributionFrequency ?? pot.contribution_frequency ?? null,
      schedule_anchor_round: pot.scheduleAnchorRound ?? pot.schedule_anchor_round ?? null,
      schedule_anchor_at: pot.scheduleAnchorAt ?? pot.schedule_anchor_at ?? null,
      on_chain: pot.onChain ?? pot.on_chain ?? false
    })
    .select("*")
    .single();
  if (error) throw error;
  return mapPotRow(data);
}

async function recordTransaction(transaction) {
  if (!supabase) return transaction;
  const { data, error } = await supabase
    .from("gtpot_transactions")
    .upsert({
      id: transaction.id,
      wallet_address: transaction.walletAddress,
      pot_id: transaction.potId || null,
      method: transaction.method,
      status: transaction.status,
      hash: transaction.hash || null,
      xdr: transaction.xdr || null
    })
    .select("*")
    .single();
  if (error) throw error;
  return mapTransactionRow(data);
}

async function claimTransactionSubmission(id, walletAddress, hash) {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("gtpot_transactions")
    .update({ status:"Submitting", hash })
    .eq("id", id)
    .eq("wallet_address", walletAddress)
    .eq("status", "Prepared")
    .is("hash", null)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return mapTransactionRow(data);
}

async function getTransaction(id) {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("gtpot_transactions")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return mapTransactionRow(data);
}

async function listTransactionsFrom(client, walletAddress, potId = null, limit = 50) {
  if (!client) return [];
  let query = client
    .from("gtpot_transactions")
    .select("id,wallet_address,pot_id,method,status,hash,created_at,updated_at")
    .eq("wallet_address", walletAddress)
    .order("updated_at", { ascending:false })
    .limit(limit);
  if (potId) query = query.eq("pot_id", potId);
  const { data, error } = await query;
  if (error) throw error;
  return (data || []).map(mapTransactionRow);
}

async function listTransactions(walletAddress, potId = null, limit = 50) {
  return listTransactionsFrom(supabase, walletAddress, potId, limit);
}

async function listPotTransactions(potId, limit = 1000) {
  if (!supabase) return [];
  const pageSize = 500;
  const transactions = [];
  for (let offset = 0; offset < limit; offset += pageSize) {
    const lastIndex = Math.min(offset + pageSize, limit) - 1;
    const { data, error } = await supabase
      .from("gtpot_transactions")
      .select("*")
      .eq("pot_id", potId)
      .order("created_at", { ascending:true })
      .range(offset, lastIndex);
    if (error) throw error;
    transactions.push(...(data || []).map(mapTransactionRow));
    if (!data || data.length < pageSize) break;
  }
  return transactions;
}

async function recordNotification(notification) {
  if (!supabase) return notification;
  const { data, error } = await supabase
    .from("gtpot_notifications")
    .upsert({
      id:notification.id,
      wallet_address: notification.walletAddress,
      kind: notification.kind,
      title: notification.title,
      body: notification.body
    }, { onConflict:"id", ignoreDuplicates:true })
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return data || notification;
}

async function listNotifications(address, limit = 50) {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("gtpot_notifications")
    .select("*")
    .eq("wallet_address", address)
    .order("created_at", { ascending:false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

async function markNotificationRead(address, id) {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("gtpot_notifications")
    .update({ read:true })
    .eq("id", id)
    .eq("wallet_address", address)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function enqueueNotification(notification) {
  if (!supabase) return notification;
  const { data, error } = await supabase
    .from("gtpot_notification_outbox")
    .upsert({
      id:notification.id,
      wallet_address:notification.walletAddress,
      kind:notification.kind,
      title:notification.title,
      body:notification.body,
      status:"pending",
      attempts:0
    }, { onConflict:"id", ignoreDuplicates:true })
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return data || notification;
}

async function listPendingNotifications(limit = 20) {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("gtpot_notification_outbox")
    .select("*")
    .eq("status","pending")
    .limit(limit);
  if (error) throw error;
  return (data || []).map(item => ({
    id:item.id,
    walletAddress:item.wallet_address,
    kind:item.kind,
    title:item.title,
    body:item.body,
    status:item.status,
    attempts:item.attempts
  }));
}

async function updateNotificationOutbox(id, update) {
  if (!supabase) return null;
  const payload = {};
  if (update.status !== undefined) payload.status = update.status;
  if (update.attempts !== undefined) payload.attempts = update.attempts;
  if (update.lastError !== undefined) payload.last_error = update.lastError;
  const { data, error } = await supabase
    .from("gtpot_notification_outbox")
    .update(payload)
    .eq("id",id)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function getIndexerCheckpoint(networkId, contractId) {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("gtpot_indexer_checkpoints")
    .select("*")
    .eq("network_id", networkId)
    .eq("contract_id", contractId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function saveIndexerCheckpoint(checkpoint) {
  if (!supabase) return checkpoint;
  const { data, error } = await supabase
    .from("gtpot_indexer_checkpoints")
    .upsert({
      network_id:checkpoint.networkId,
      contract_id:checkpoint.contractId,
      ledger:checkpoint.ledger,
      cursor:checkpoint.cursor
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

async function recordIndexedEvent(event) {
  return (await recordIndexedEvents([event])) > 0;
}

async function recordIndexedEvents(events) {
  if (!events.length) return 0;
  if (!supabase) return events.length;
  let inserted = 0;
  for (let offset = 0; offset < events.length; offset += 200) {
    const rows = events.slice(offset, offset + 200).map(event => ({
      event_id:event.eventId,
      network_id:event.networkId,
      contract_id:event.contractId,
      ledger:event.ledger,
      tx_hash:event.txHash,
      type:event.type,
      topic:event.topic,
      value:event.value,
      raw:event.raw
    }));
    const { data, error } = await supabase
      .from("gtpot_contract_events")
      .upsert(rows, { onConflict:"event_id", ignoreDuplicates:true })
      .select("event_id");
    if (error) throw error;
    inserted += (data || []).length;
  }
  return inserted;
}

async function listIndexedEventsByHashes(hashes) {
  const uniqueHashes = [...new Set((hashes || []).filter(hash =>
    typeof hash === "string" && hash.length > 0))];
  if (!uniqueHashes.length) return [];
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("gtpot_contract_events")
    .select("event_id,ledger,tx_hash")
    .in("tx_hash", uniqueHashes);
  if (error) throw error;
  return (data || []).map(mapIndexedEventRow);
}

async function listIndexerWalletAddresses() {
  if (!supabase) return [];
  const addresses = new Set();
  const pageSize = 1000;
  for (let offset = 0;; offset += pageSize) {
    const { data, error } = await supabase
      .from("gtpot_transactions")
      .select("wallet_address")
      .order("wallet_address", { ascending:true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    for (const row of data || []) {
      if (typeof row.wallet_address === "string" && row.wallet_address.length > 0) {
        addresses.add(row.wallet_address);
      }
    }
    if (!data || data.length < pageSize) break;
  }
  return [...addresses].sort();
}

module.exports = {
  isConfigured: Boolean(supabase),
  createAuthChallengeRepository,
  createAuthChallenge:authChallengeRepository.createAuthChallenge,
  consumeAuthChallengeRateLimit:authChallengeRepository.consumeAuthChallengeRateLimit,
  consumeAuthChallenge:authChallengeRepository.consumeAuthChallenge,
  mapPotRow,
  mapTransactionRow,
  mapIndexedEventRow,
  getProfile,
  getOrCreateProfile,
  createSession,
  getSessionAddress,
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
  listTransactionsFrom,
  recordNotification,
  getIndexerCheckpoint,
  saveIndexerCheckpoint,
  recordIndexedEvent,
  recordIndexedEvents,
  listIndexedEventsByHashes,
  listIndexerWalletAddresses,
  listNotifications,
  markNotificationRead,
  enqueueNotification,
  listPendingNotifications,
  updateNotificationOutbox
};
