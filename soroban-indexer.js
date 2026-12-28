const crypto = require("node:crypto");
let StellarSdk;

const activeIndexRuns = new Set();
const MAX_EVENT_PAGES = 100;
const MAX_EVENTS_PER_RUN = 50000;
const EVENT_PAGE_LIMIT = 200;
const INITIAL_LEDGER_RANGE = 1000;
const INDEXER_CURSOR_PREFIX = "gtpot-indexer-v2:";
const LEGACY_CURSOR_PREFIX = "gtpot-indexer-v1:";
const COMPLETED_CURSOR = `${INDEXER_CURSOR_PREFIX}checkpoint`;
const MAX_WALLETS_PER_FILTER_GROUP = 18;
const NETWORK_NATIVE_SACS = {
  testnet:"CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  mainnet:"CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
  futurenet:"CB64D3G7SM2RTH6JSGG34DDTFTQ5CFDKVDZJZSODMCX4NJ2HV2KN7OHT"
};

function jsonSafe(value) {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (!value || typeof value !== "object") return value;
  if (typeof value.toJSON === "function") return jsonSafe(value.toJSON());
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonSafe(item)]));
}

function walletSetHash(wallets) {
  return crypto.createHash("sha256").update(wallets.join("\n")).digest("hex");
}

function makeWalletGroups(wallets) {
  if (!wallets.length) return [[]];
  const groups = [];
  for (let index = 0; index < wallets.length; index += MAX_WALLETS_PER_FILTER_GROUP) {
    groups.push(wallets.slice(index, index + MAX_WALLETS_PER_FILTER_GROUP));
  }
  return groups;
}

class SorobanIndexer {
  constructor({
    rpcUrl,
    contractId,
    networkId = "testnet",
    store,
    rpc = null,
    retries = 3,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
    maxPages = MAX_EVENT_PAGES,
    maxEventsPerRun = MAX_EVENTS_PER_RUN,
    pageLimit = EVENT_PAGE_LIMIT,
    onEvents = null,
    stellarSdk = null
  }) {
    StellarSdk = stellarSdk || require("@stellar/stellar-sdk");
    this.rpcUrl = rpcUrl;
    this.contractId = contractId;
    this.networkId = networkId;
    this.store = store;
    this.rpc = rpc || (rpcUrl ? new StellarSdk.rpc.Server(rpcUrl) : null);
    this.retries = retries;
    this.sleep = sleep;
    this.maxPages = maxPages;
    this.maxEventsPerRun = maxEventsPerRun;
    this.pageLimit = pageLimit;
    this.onEvents = onEvents;
    this.running = false;
    this.lastResult = null;
    this.lastError = null;
    this.lastRunAt = null;
  }

  async withRetry(operation) {
    let lastError;
    for (let attempt = 0; attempt < this.retries; attempt++) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;
        if (attempt + 1 < this.retries) {
          await this.sleep(Math.min(1000, 250 * (2 ** attempt)));
        }
      }
    }
    throw lastError;
  }

  async runOnce() {
    const lockKey = `${this.networkId}:${this.contractId}`;
    if (this.running || activeIndexRuns.has(lockKey)) {
      const result = { status:"Already running", processed:0, checkpoint:null, continuation:null };
      this.lastResult = result;
      return result;
    }
    activeIndexRuns.add(lockKey);
    this.running = true;
    try {
      this.lastRunAt = new Date().toISOString();
      const result = await this.runOnceLocked();
      this.lastResult = result;
      this.lastError = null;
      return result;
    } catch (error) {
      this.lastError = String(error.message || error);
      throw error;
    } finally {
      this.running = false;
      activeIndexRuns.delete(lockKey);
    }
  }

  async runOnceLocked() {
    if (!this.rpc || !this.contractId) return { status:"Configuration pending", processed:0 };
    const latest = await this.withRetry(() => this.rpc.getLatestLedger());
    const latestLedger = Number(latest.sequence ?? latest.latestLedger ?? latest);
    if (!Number.isSafeInteger(latestLedger) || latestLedger < 1) {
      throw new Error("Indexer RPC returned an invalid latest ledger.");
    }
    const checkpoint = await this.store.getIndexerCheckpoint(this.networkId, this.contractId);
    const rawCursor = checkpoint?.cursor || null;
    const pending = this.parsePendingCursor(rawCursor);
    const wallets = await this.getWalletAddresses();
    let walletGroups = makeWalletGroups(wallets);
    const currentWalletSetHash = walletSetHash(wallets);
    const checkpointLedger = Number(checkpoint?.ledger || 0);
    let startLedger;
    let endLedgerExclusive;
    let cursor = null;
    let groupIndex = 0;
    let seenCursors = new Set();

    if (pending?.version === 1) {
      startLedger = Math.max(1, pending.startLedger - 1);
      endLedgerExclusive = pending.endLedger + 1;
    } else if (pending) {
      startLedger = pending.startLedger;
      endLedgerExclusive = pending.endLedgerExclusive;
      if (pending.walletSetHash === currentWalletSetHash) {
        groupIndex = Math.min(pending.groupIndex, walletGroups.length - 1);
        cursor = pending.cursor || null;
        seenCursors = new Set(pending.seenCursors || []);
      }
    } else {
      const isVersionedCheckpoint = rawCursor === COMPLETED_CURSOR;
      startLedger = checkpointLedger > 0
        ? checkpointLedger + (isVersionedCheckpoint ? 1 : 0)
        : Math.max(1, latestLedger - INITIAL_LEDGER_RANGE + 1);
      endLedgerExclusive = Math.min(latestLedger + 1, startLedger + INITIAL_LEDGER_RANGE);
    }

    if (startLedger > latestLedger) {
      return { status:"Current", processed:0, checkpoint:checkpointLedger, continuation:null };
    }
    if (endLedgerExclusive > latestLedger + 1) {
      return {
        status:"Waiting for ledger",
        processed:0,
        checkpoint:checkpointLedger,
        continuation:{ startLedger, endLedger:endLedgerExclusive - 1, cursor }
      };
    }
    if (groupIndex >= walletGroups.length) {
      groupIndex = 0;
      cursor = null;
      seenCursors.clear();
    }

    const groupsHash = currentWalletSetHash;
    const filtersForGroup = index => this.buildFilters(walletGroups[index]);
    let processed = 0;
    let eventCount = 0;
    let pageCount = 0;

    const savePending = async (nextCursor, index = groupIndex, seen = seenCursors) => {
      const state = {
        startLedger,
        endLedgerExclusive,
        groupIndex:index,
        groupCount:walletGroups.length,
        cursor:nextCursor,
        seenCursors:[...seen],
        walletSetHash:groupsHash
      };
      await this.store.saveIndexerCheckpoint({
        networkId:this.networkId,
        contractId:this.contractId,
        ledger:checkpointLedger,
        cursor:this.encodePendingCursor(state)
      });
    };

    if (pending?.version === 1 || (pending && pending.walletSetHash !== currentWalletSetHash)) {
      await savePending(null, 0, new Set());
    }

    while (pageCount < this.maxPages && eventCount < this.maxEventsPerRun) {
      let response;
      const filters = filtersForGroup(groupIndex);
      if (typeof this.rpc.queryEvents === "function") {
        const request = cursor
          ? { cursor, limit:this.pageLimit, filters }
          : {
              minLedger:startLedger,
              maxLedger:endLedgerExclusive - 1,
              filters,
              limit:this.pageLimit
            };
        try {
          response = await this.withRetry(() => this.rpc.queryEvents(request));
        } catch (error) {
          if (!/method not found|unsupported|not available/i.test(String(error.message || error))) throw error;
          response = await this.fetchGetEvents(cursor, startLedger, endLedgerExclusive, filters);
        }
      } else {
        response = await this.fetchGetEvents(cursor, startLedger, endLedgerExclusive, filters);
      }

      pageCount++;
      const responseEvents = Array.isArray(response.events) ? response.events : [];
      eventCount += responseEvents.length;
      const inRangeEvents = [];
      let reachedBeyondRange = false;
      for (const event of responseEvents) {
        const ledger = event.ledger == null ? null : Number(event.ledger);
        if (ledger !== null && ledger >= endLedgerExclusive) {
          reachedBeyondRange = true;
          continue;
        }
        if (ledger !== null && ledger < startLedger) continue;
        inRangeEvents.push(this.normalizeEvent(event));
      }

      if (inRangeEvents.length) {
        processed += await this.persistEvents(inRangeEvents);
        if (this.onEvents) await this.onEvents(inRangeEvents);
      }

      const nextCursor = response.cursor || null;
      if (response.scanStatus === "WAITING_FOR_LEDGERS") {
        if (nextCursor && seenCursors.has(nextCursor)) {
          throw new Error("Indexer RPC returned a repeated cursor while waiting for ledgers.");
        }
        if (nextCursor) seenCursors.add(nextCursor);
        await savePending(nextCursor);
        return {
          status:"Waiting for ledger",
          processed,
          checkpoint:checkpointLedger,
          continuation:{
            startLedger,
            endLedger:endLedgerExclusive - 1,
            groupIndex,
            groupCount:walletGroups.length,
            cursor:nextCursor
          }
        };
      }

      const rangeComplete = reachedBeyondRange ||
        response.scanStatus === "COMPLETE" ||
        response.scanStatus === "OLDEST_REACHED" ||
        responseEvents.length < this.pageLimit ||
        !nextCursor;
      if (!rangeComplete) {
        if (seenCursors.has(nextCursor)) {
          throw new Error("Indexer RPC returned a repeated continuation cursor.");
        }
        seenCursors.add(nextCursor);
        cursor = nextCursor;
        await savePending(cursor);
        if (pageCount >= this.maxPages || eventCount >= this.maxEventsPerRun) {
          return {
            status:"Batch limit reached",
            processed,
            checkpoint:checkpointLedger,
            continuation:{
              startLedger,
              endLedger:endLedgerExclusive - 1,
              groupIndex,
              groupCount:walletGroups.length,
              cursor
            }
          };
        }
        continue;
      }

      if (groupIndex + 1 < walletGroups.length) {
        groupIndex++;
        cursor = null;
        seenCursors = new Set();
        await savePending(null, groupIndex, seenCursors);
        continue;
      }

      const latestWallets = await this.getWalletAddresses();
      if (walletSetHash(latestWallets) !== groupsHash) {
        wallets.splice(0, wallets.length, ...latestWallets);
        walletGroups = makeWalletGroups(wallets);
        groupIndex = 0;
        cursor = null;
        seenCursors = new Set();
        await savePending(null, groupIndex, seenCursors);
        continue;
      }

      const completedLedger = endLedgerExclusive - 1;
      await this.store.saveIndexerCheckpoint({
        networkId:this.networkId,
        contractId:this.contractId,
        ledger:completedLedger,
        cursor:COMPLETED_CURSOR,
        updated_at:new Date().toISOString()
      });
      return { status:"Indexed", processed, checkpoint:completedLedger, continuation:null };
    }

    const nextCursor = cursor;
    await savePending(nextCursor);
    return {
      status:"Batch limit reached",
      processed,
      checkpoint:checkpointLedger,
      continuation:{
        startLedger,
        endLedger:endLedgerExclusive - 1,
        groupIndex,
        groupCount:walletGroups.length,
        cursor:nextCursor
      }
    };
  }

  async getWalletAddresses() {
    if (typeof this.store.listIndexerWalletAddresses !== "function") return [];
    const values = await this.store.listIndexerWalletAddresses();
    const addresses = [...new Set((values || []).filter(value =>
      typeof value === "string" && value.length > 0))].sort();
    for (const address of addresses) {
      if (!StellarSdk.StrKey.isValidEd25519PublicKey(address)) {
        throw new Error("Indexer encountered an invalid transaction source wallet address.");
      }
    }
    return addresses;
  }

  buildFilters(wallets) {
    const filters = [{ type:"contract", contractIds:[this.contractId] }];
    const sac = NETWORK_NATIVE_SACS[this.networkId];
    if (!sac) return filters;
    const feeSymbol = StellarSdk.xdr.ScVal.scvSymbol("fee").toXDR("base64");
    const transferSymbol = StellarSdk.xdr.ScVal.scvSymbol("transfer").toXDR("base64");
    const contractAddress = new StellarSdk.Address(this.contractId).toScVal().toXDR("base64");
    const feeTopics = wallets.map(address => [
      feeSymbol,
      new StellarSdk.Address(address).toScVal().toXDR("base64")
    ]);
    const transferTopics = [
      [transferSymbol, "*", contractAddress, "**"],
      [transferSymbol, contractAddress, "*", "**"]
    ];
    filters.push({
      type:"contract",
      contractIds:[sac],
      topics:[...transferTopics, ...feeTopics.slice(0, 3)]
    });
    for (let index = 3; index < feeTopics.length; index += 5) {
      filters.push({
        type:"contract",
        contractIds:[sac],
        topics:feeTopics.slice(index, index + 5)
      });
    }
    return filters;
  }

  async fetchGetEvents(cursor, startLedger, endLedgerExclusive, filters) {
    const request = { filters, limit:this.pageLimit };
    if (cursor) request.cursor = cursor;
    else {
      request.startLedger = startLedger;
      request.endLedger = endLedgerExclusive;
    }
    return this.withRetry(() => this.rpc.getEvents(request));
  }

  normalizeEvent(event) {
    const safeEvent = jsonSafe(event);
    const eventId = typeof safeEvent.id === "string" && safeEvent.id
      ? safeEvent.id
      : `${safeEvent.txHash || "tx"}:${safeEvent.ledger || ""}:${JSON.stringify(safeEvent.topic || [])}:${JSON.stringify(safeEvent.value || "")}:${safeEvent.pagingToken || ""}`;
    return {
      networkId:this.networkId,
      contractId:this.contractId,
      eventId,
      ledger:safeEvent.ledger,
      txHash:safeEvent.txHash || null,
      type:safeEvent.type || "contract",
      topic:safeEvent.topic || null,
      value:safeEvent.value || null,
      raw:safeEvent
    };
  }

  async persistEvents(events) {
    if (typeof this.store.recordIndexedEvents === "function") {
      return this.store.recordIndexedEvents(events);
    }
    let inserted = 0;
    for (const event of events) {
      if (await this.store.recordIndexedEvent(event)) inserted++;
    }
    return inserted;
  }

  parsePendingCursor(cursor) {
    if (!cursor) return null;
    if (cursor.startsWith(LEGACY_CURSOR_PREFIX)) {
      try {
        const pending = JSON.parse(cursor.slice(LEGACY_CURSOR_PREFIX.length));
        if (!Number.isInteger(pending.startLedger) || !Number.isInteger(pending.endLedger) ||
            !pending.cursor || typeof pending.cursor !== "string") return null;
        return { ...pending, version:1 };
      } catch (_) {
        return null;
      }
    }
    if (!cursor.startsWith(INDEXER_CURSOR_PREFIX) || cursor === COMPLETED_CURSOR) return null;
    try {
      const pending = JSON.parse(cursor.slice(INDEXER_CURSOR_PREFIX.length));
      if (!Number.isInteger(pending.startLedger) ||
          !Number.isInteger(pending.endLedgerExclusive) ||
          !Number.isInteger(pending.groupIndex) ||
          typeof pending.walletSetHash !== "string" ||
          (pending.cursor !== null && typeof pending.cursor !== "string")) return null;
      return { ...pending, version:2 };
    } catch (_) {
      return null;
    }
  }

  encodePendingCursor(state) {
    return `${INDEXER_CURSOR_PREFIX}${JSON.stringify(state)}`;
  }

  async getStatus() {
    const checkpoint = await this.store.getIndexerCheckpoint(this.networkId, this.contractId);
    const rawCursor = checkpoint?.cursor || null;
    const pending = this.parsePendingCursor(rawCursor);
    const invalidCursor = Boolean(rawCursor && !pending && rawCursor !== COMPLETED_CURSOR);
    const hasCompletedCheckpoint = Number(checkpoint?.ledger || 0) > 0 ||
      rawCursor === COMPLETED_CURSOR;
    const lease = typeof this.store.getIndexerWorkerLease === "function"
      ? await this.store.getIndexerWorkerLease(this.networkId, this.contractId)
      : null;
    const worker = lease ? {
      status:lease.status,
      state:lease.state || null,
      heartbeatAt:lease.heartbeatAt ? new Date(lease.heartbeatAt).toISOString() : null,
      expiresAt:lease.expiresAt ? new Date(lease.expiresAt).toISOString() : null,
      lastCycleAt:lease.lastCycleAt || null,
      lastCycleStatus:lease.lastCycleStatus || null,
      consecutiveFailures:Number(lease.consecutiveFailures || 0),
      hasError:Boolean(lease.lastError)
    } : {
      status:"not_observed",
      state:null,
      heartbeatAt:null,
      expiresAt:null,
      lastCycleAt:null,
      lastCycleStatus:null,
      consecutiveFailures:0,
      hasError:false
    };
    return {
      status:this.running ? "Running" : invalidCursor ? "Invalid continuation" :
        pending ? "Continuation pending" : "Checkpointed",
      running:this.running || worker.status === "running" ? true : lease ? false : null,
      worker,
      checkpoint:pending
        ? Number(pending.endLedgerExclusive - 1 || pending.endLedger)
        : Number(checkpoint?.ledger || 0),
      ledger:Number(checkpoint?.ledger || 0),
      continuation:pending ? {
        startLedger:pending.startLedger,
        endLedger:pending.version === 1 ? pending.endLedger : pending.endLedgerExclusive - 1,
        groupIndex:pending.groupIndex ?? 0,
        groupCount:pending.groupCount ?? null,
        cursor:pending.cursor,
        seenCursorCount:Array.isArray(pending.seenCursors) ? pending.seenCursors.length : 0
      } : null,
      invalidContinuation:invalidCursor,
      lastSuccessfulAt:checkpoint?.last_successful_at ||
        (hasCompletedCheckpoint ? checkpoint?.updated_at || null : null),
      lastRunAt:this.lastRunAt || worker.lastCycleAt,
      lastResult:this.lastResult,
      currentError:this.lastError
    };
  }
}

module.exports = { SorobanIndexer };
