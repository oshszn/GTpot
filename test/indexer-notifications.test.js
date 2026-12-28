const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const StellarSdk = require("@stellar/stellar-sdk");
const { SorobanIndexer } = require("../soroban-indexer");
const { NotificationService } = require("../notifications");
const {
  createBoundedCycle,
  createWorkerRuntime,
  getFailureBackoffMs,
  CATCH_UP_INTERVAL_MS
} = require("../worker");
const {
  createIndexerWorkerLease,
  createLeaseGuardedIndexerStore,
  acquireOrWaitForIndexerWorkerLease
} = require("../indexer-worker-lease");

const TEST_CONTRACT = StellarSdk.StrKey.encodeContract(Buffer.alloc(32, 1));
const SECOND_TEST_CONTRACT = StellarSdk.StrKey.encodeContract(Buffer.alloc(32, 2));
const EMPTY_WALLET_HASH = crypto.createHash("sha256").update("").digest("hex");

function createStore(walletAddresses = []) {
  const checkpoints = new Map();
  const events = new Map();
  const outbox = new Map();
  const notifications = new Map();
  return {
    async getIndexerCheckpoint(networkId, contractId) {
      return checkpoints.get(`${networkId}:${contractId}`) || null;
    },
    async saveIndexerCheckpoint(checkpoint) {
      checkpoints.set(`${checkpoint.networkId}:${checkpoint.contractId}`, checkpoint);
    },
    async recordIndexedEvent(event) {
      if (events.has(event.eventId)) return false;
      events.set(event.eventId, event);
      return true;
    },
    async recordIndexedEvents(batch) {
      let inserted = 0;
      for (const event of batch) {
        if (events.has(event.eventId)) continue;
        events.set(event.eventId, event);
        inserted++;
      }
      return inserted;
    },
    async listIndexerWalletAddresses() {
      return walletAddresses;
    },
    async enqueueNotification(notification) {
      if (!outbox.has(notification.id)) {
        outbox.set(notification.id, { ...notification, status:"pending", attempts:0 });
      }
    },
    async recordNotification(notification) {
      if (!notifications.has(notification.id)) {
        notifications.set(notification.id, { ...notification, read:false });
      }
    },
    async listPendingNotifications(limit) {
      return [...outbox.values()].filter(item => item.status === "pending").slice(0, limit);
    },
    async updateNotificationOutbox(id, update) {
      outbox.set(id, { ...outbox.get(id), ...update });
    },
    checkpoints,
    events,
    outbox,
    notifications
  };
}

test("indexer filters GTpot and native SAC contract events", async () => {
  const store = createStore();
  let receivedFilters;
  const rpc = {
    async getLatestLedger() { return { sequence:100 }; },
    async getEvents(request) { receivedFilters=request.filters; return { events:[], cursor:null }; }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, networkId:"testnet", store, rpc, retries:1 });
  await indexer.runOnce();
  assert.deepEqual(receivedFilters[0].contractIds, [TEST_CONTRACT]);
  assert.deepEqual(receivedFilters[1].contractIds, [
    "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
  ]);
  assert.deepEqual(receivedFilters[1].topics[0].slice(0, 2), [
    StellarSdk.xdr.ScVal.scvSymbol("transfer").toXDR("base64"),
    "*"
  ]);
  assert.equal(receivedFilters[1].topics[0].at(-1), "**");
});

test("indexer ignores events outside the bounded ledger range", async () => {
  const store = createStore();
  const rpc = {
    async getLatestLedger() { return { sequence:100 }; },
    async getEvents() { return { events:[{ id:"before", ledger:0 },{ id:"inside", ledger:100 }], cursor:null }; }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1 });
  await indexer.runOnce();
  assert.equal(store.events.size, 1);
  assert.equal(store.events.has("inside"), true);
  assert.equal(store.events.has("before"), false);
});

test("indexer is idempotent and persists checkpoints", async () => {
  const store = createStore();
  const rpc = {
    async getLatestLedger() { return { sequence:101 }; },
    async getEvents(request) {
      if (request.startLedger) {
        return { events:[
          { id:"event-1", ledger:100, txHash:"tx1", type:"contract" },
          { id:"event-1", ledger:100, txHash:"tx1", type:"contract" }
        ], cursor:"cursor-1" };
      }
      return { events:[{ id:"event-2", ledger:101, txHash:"tx2", type:"contract" }], cursor:null };
    }
  };
  const indexer = new SorobanIndexer({
    rpcUrl:"mock://rpc",
    contractId:TEST_CONTRACT,
    store,
    rpc,
    retries:1,
    pageLimit:2
  });
  const first = await indexer.runOnce();
  assert.equal(first.processed, 2);
  assert.equal(store.events.size, 2);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).ledger, 101);
});

test("indexed event callback runs after idempotent event persistence", async () => {
  const store = createStore();
  let callbackSawPersistedEvent = false;
  const rpc = {
    async getLatestLedger() { return { sequence:100 }; },
    async getEvents() {
      return {
        events:[{ id:"callback-event", ledger:100, txHash:"callback-hash", topic:[], value:null }],
        cursor:null
      };
    }
  };
  const indexer = new SorobanIndexer({
    rpcUrl:"mock://rpc",
    contractId:TEST_CONTRACT,
    store,
    rpc,
    retries:1,
    onEvents:async events => {
      callbackSawPersistedEvent = store.events.has(events[0].eventId);
    }
  });
  const result = await indexer.runOnce();
  assert.equal(result.status, "Indexed");
  assert.equal(callbackSawPersistedEvent, true);
  const second = await indexer.runOnce();
  assert.equal(second.processed, 0);
});

test("overlapping indexer instances cannot run concurrently", async () => {
  const store = createStore();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const rpc = {
    async getLatestLedger() { await gate; return { sequence:10 }; },
    async getEvents() { return { events:[], cursor:null }; }
  };
  const first = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:SECOND_TEST_CONTRACT, store, rpc, retries:1 });
  const second = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:SECOND_TEST_CONTRACT, store, rpc, retries:1 });
  const running = first.runOnce();
  await new Promise(resolve => setImmediate(resolve));
  const overlap = await second.runOnce();
  assert.equal(overlap.status, "Already running");
  release();
  await running;
});

test("indexer retries failed RPC requests", async () => {
  let attempts = 0;
  const store = createStore();
  const rpc = {
    async getLatestLedger() {
      attempts++;
      if (attempts < 3) throw new Error("temporary RPC failure");
      return { sequence:50 };
    },
    async getEvents() { return { events:[], cursor:null }; }
  };
  const indexer = new SorobanIndexer({
    rpcUrl:"mock://rpc",
    contractId:TEST_CONTRACT,
    networkId:"testnet",
    store,
    rpc,
    retries:3,
    sleep:async()=>{}
  });
  const result = await indexer.runOnce();
  assert.equal(result.status, "Indexed");
  assert.equal(attempts, 3);
});

test("indexer retries RPC failure between pages without advancing checkpoint", async () => {
  const store = createStore();
  let firstPage = true;
  let failCursor = false;
  const rpc = {
    async getLatestLedger() { return { sequence:20 }; },
    async getEvents(request) {
      if (request.startLedger && firstPage) {
        firstPage = false;
        return { events:[{ id:"event-a", ledger:2 }], cursor:"cursor-a" };
      }
      if (!failCursor) {
        failCursor = true;
        throw new Error("temporary page failure");
      }
      return { events:[{ id:"event-b", ledger:3 }], cursor:null };
    }
  };
  const indexer = new SorobanIndexer({
    rpcUrl:"mock://rpc",
    contractId:TEST_CONTRACT,
    store,
    rpc,
    retries:2,
    sleep:async()=>{},
    pageLimit:1
  });
  const result = await indexer.runOnce();
  assert.equal(result.status, "Indexed");
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).ledger, 20);
  assert.equal(store.events.size, 2);
});

test("indexer persists incomplete cursor and resumes without advancing checkpoint", async () => {
  const store = createStore();
  let page = 0;
  const rpc = {
    async getLatestLedger() { return { sequence:20 }; },
    async getEvents(request) {
      page++;
      if (page === 1) return { events:[{ id:"event-a", ledger:2, txHash:"tx-a", type:"contract" }], cursor:"cursor-a" };
      if (page === 2) return { events:[{ id:"event-b", ledger:3, txHash:"tx-b", type:"contract" }], cursor:null };
      throw new Error("unexpected extra request");
    }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1, pageLimit:1 });
  const result = await indexer.runOnce();
  assert.equal(result.status, "Indexed");
  assert.equal(result.processed, 2);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).ledger, 20);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).cursor, "gtpot-indexer-v2:checkpoint");
});

test("indexer detects repeated cursors", async () => {
  const store = createStore();
  const rpc = {
    async getLatestLedger() { return { sequence:10 }; },
    async getEvents(request) {
      const eventId = request.startLedger ? "event-a" : "event-b";
      return { events:[{ id:eventId, ledger:5 }], cursor:"same" };
    }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1, pageLimit:1 });
  await assert.rejects(() => indexer.runOnce(), /repeated.*cursor|too many repeated|bounded page limit/i);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`)?.ledger || 0, 0);
  assert.equal(store.events.size, 2);
});

test("database failure does not advance checkpoint", async () => {
  const store = createStore();
  store.recordIndexedEvents = async () => { throw new Error("database unavailable"); };
  const rpc = {
    async getLatestLedger() { return { sequence:10 }; },
    async getEvents() { return { events:[{ id:"event-a", ledger:5 }], cursor:null }; }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1 });
  await assert.rejects(() => indexer.runOnce(), /database unavailable/);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`), undefined);
});

test("worker restart resumes a versioned continuation cursor", async () => {
  const pendingStore = createStore();
  pendingStore.saveIndexerCheckpoint({
    networkId:"testnet",
    contractId:TEST_CONTRACT,
    ledger:0,
    cursor:`gtpot-indexer-v2:${JSON.stringify({
      startLedger:1,
      endLedgerExclusive:41,
      groupIndex:0,
      groupCount:1,
      cursor:"cursor-a",
      seenCursors:["cursor-a"],
      walletSetHash:EMPTY_WALLET_HASH
    })}`
  });
  const restartRpc = {
    async getLatestLedger() { return { sequence:40 }; },
    async getEvents(request) {
      assert.equal(request.cursor, "cursor-a");
      return { events:[{ id:"event-b", ledger:3 }], cursor:null };
    }
  };
  const restarted = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store:pendingStore, rpc:restartRpc, retries:1 });
  const result = await restarted.runOnce();
  assert.equal(result.status, "Indexed");
  assert.equal(pendingStore.checkpoints.get(`testnet:${TEST_CONTRACT}`).ledger, 40);
});

test("initial sync starts inside a bounded recent ledger range", async () => {
  const store = createStore();
  let received;
  const rpc = {
    async getLatestLedger() { return { sequence:10000 }; },
    async getEvents(request) {
      received = request;
      return { events:[], cursor:null };
    }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1 });
  await indexer.runOnce();
  assert.equal(received.startLedger, 9001);
  assert.equal(received.endLedger, 10001);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).ledger, 10000);
});

test("page cap saves progress and resumes from the last persisted cursor", async () => {
  const store = createStore();
  let requests = 0;
  const rpc = {
    async getLatestLedger() { return { sequence:1000 }; },
    async getEvents(request) {
      requests++;
      if (request.startLedger) return { events:[{ id:"first", ledger:500 }], cursor:"next-page" };
      if (request.cursor === "next-page") return { events:[{ id:"second", ledger:501 }], cursor:null };
      throw new Error("unexpected request");
    }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1, pageLimit:1, maxPages:1 });
  const first = await indexer.runOnce();
  assert.equal(first.status, "Batch limit reached");
  assert.equal(store.events.size, 1);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).ledger, 0);
  assert.match(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).cursor, /^gtpot-indexer-v2:/);
  const resumed = await indexer.runOnce();
  assert.equal(resumed.status, "Indexed");
  assert.equal(store.events.size, 2);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).ledger, 1000);
  assert.equal(requests, 2);
});

test("legacy continuation restarts its range safely for the new filters", async () => {
  const store = createStore();
  await store.saveIndexerCheckpoint({
    networkId:"testnet",
    contractId:TEST_CONTRACT,
    ledger:100,
    cursor:'gtpot-indexer-v1:{"startLedger":101,"endLedger":200,"cursor":"legacy","seenCursors":["legacy"]}'
  });
  let request;
  const rpc = {
    async getLatestLedger() { return { sequence:250 }; },
    async getEvents(value) {
      request = value;
      return { events:[], cursor:"old-filter-continuation" };
    }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1 });
  const result = await indexer.runOnce();
  assert.equal(result.status, "Indexed");
  assert.equal(request.startLedger, 100);
  assert.equal(request.endLedger, 201);
  assert.equal(request.cursor, undefined);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).ledger, 200);
});

test("legacy checkpoint reprocesses its last ledger once, then advances exclusively", async () => {
  const store = createStore();
  await store.saveIndexerCheckpoint({
    networkId:"testnet",
    contractId:TEST_CONTRACT,
    ledger:100,
    cursor:null
  });
  let request;
  const rpc = {
    async getLatestLedger() { return { sequence:1200 }; },
    async getEvents(value) { request=value; return { events:[], cursor:null }; }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1 });
  await indexer.runOnce();
  assert.equal(request.startLedger, 100);
  assert.equal(request.endLedger, 1100);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).ledger, 1099);
  await indexer.runOnce();
  assert.equal(request.startLedger, 1100);
});

test("short bounded pages stop even when RPC returns an out-of-range cursor", async () => {
  const store = createStore();
  let calls = 0;
  const rpc = {
    async getLatestLedger() { return { sequence:100 }; },
    async getEvents() {
      calls++;
      return { events:[{ id:"in-range", ledger:100 }], cursor:"cursor-past-end" };
    }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1 });
  await indexer.runOnce();
  assert.equal(calls, 1);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).ledger, 100);
  assert.equal(store.events.size, 1);
});

test("event persistence batches duplicate deliveries idempotently and normalizes BigInt values", async () => {
  const store = createStore();
  const rpc = {
    async getLatestLedger() { return { sequence:10 }; },
    async getEvents() {
      return {
        events:[
          { id:"same", ledger:5, txHash:"tx", value:{ amount:9007199254740993n } },
          { id:"same", ledger:5, txHash:"tx", value:{ amount:9007199254740993n } }
        ],
        cursor:null
      };
    }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1 });
  const result = await indexer.runOnce();
  assert.equal(result.processed, 1);
  assert.equal(store.events.size, 1);
  assert.equal(store.events.get("same").value.amount, "9007199254740993");
});

test("more than one wallet filter group completes without exceeding RPC filter limits", async () => {
  const wallets = Array.from({ length:19 }, () => StellarSdk.Keypair.random().publicKey());
  const store = createStore(wallets);
  let calls = 0;
  const rpc = {
    async getLatestLedger() { return { sequence:10 }; },
    async getEvents(request) {
      calls++;
      assert.ok(request.filters.length <= 5);
      assert.ok(request.filters.every(filter => !filter.topics || filter.topics.length <= 5));
      return { events:[], cursor:null };
    }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1 });
  const result = await indexer.runOnce();
  assert.equal(result.status, "Indexed");
  assert.equal(calls, 2);
});

test("worker cycles serialize overlapping schedules and stop on unavailable ledgers", async () => {
  let release;
  const gate = new Promise(resolve => { release=resolve; });
  let calls = 0;
  const cycle = createBoundedCycle({
    async runOnce() {
      calls++;
      await gate;
      return { status:"Waiting for ledger" };
    }
  });
  const first = cycle();
  const overlap = await cycle();
  assert.equal(overlap.status, "Already running");
  release();
  assert.equal((await first).status, "Waiting for ledger");
  assert.equal(calls, 1);
});

test("indexer API status reports worker liveness separately from API availability", async () => {
  const store = createStore();
  const noWorker = new SorobanIndexer({
    rpcUrl:"mock://rpc",
    contractId:TEST_CONTRACT,
    store,
    rpc:{},
    retries:1
  });
  const unavailable = await noWorker.getStatus();
  assert.equal(unavailable.worker.status, "not_observed");
  assert.equal(unavailable.running, null);

  store.getIndexerWorkerLease = async () => ({
    status:"running",
    state:"idle",
    heartbeatAt:Date.parse("2026-12-28T12:00:00.000Z"),
    expiresAt:Date.parse("2026-12-28T12:01:00.000Z"),
    lastCycleStatus:"Indexed",
    consecutiveFailures:0
  });
  const active = await noWorker.getStatus();
  assert.equal(active.worker.status, "running");
  assert.equal(active.running, true);
});

test("worker lease manager permits one owner and fences checkpoint writes after lease loss", async () => {
  let ownedBy = null;
  let expiresAt = 0;
  let cursor = null;
  const now = () => 100;
  const store = {
    async acquireIndexerWorkerLease(_network, _contract, ownerId, { leaseMs, now:leaseNow }) {
      if (ownedBy && expiresAt > leaseNow) return null;
      ownedBy = ownerId;
      expiresAt = leaseNow + leaseMs;
      cursor = `${ownerId}:${expiresAt}`;
      return { ownerId, cursor };
    },
    async renewIndexerWorkerLease(_network, _contract, ownerId, expected, _update, { leaseMs, now:leaseNow }) {
      if (ownedBy !== ownerId || cursor !== expected || expiresAt <= leaseNow) return null;
      expiresAt = leaseNow + leaseMs;
      cursor = `${ownerId}:${expiresAt}`;
      return { ownerId, cursor };
    },
    async getIndexerWorkerLease() {
      return ownedBy ? { ownerId:ownedBy, status:expiresAt > now() ? "running" : "stale" } : null;
    },
    async releaseIndexerWorkerLease(_network, _contract, ownerId, expected) {
      if (ownedBy !== ownerId || cursor !== expected) return false;
      ownedBy = null;
      return true;
    }
  };
  const first = createIndexerWorkerLease(store, {
    networkId:"testnet",
    contractId:TEST_CONTRACT,
    ownerId:"worker-a",
    now
  });
  const second = createIndexerWorkerLease(store, {
    networkId:"testnet",
    contractId:TEST_CONTRACT,
    ownerId:"worker-b",
    now
  });
  assert.deepEqual(await Promise.all([first.acquire(), second.acquire()]), [true, false]);
  assert.equal(await first.assertOwned(), true);
  assert.equal(await first.release(), true);
  assert.equal(await second.acquire(), true);
  let checkpointWrites = 0;
  const guardedStore = createLeaseGuardedIndexerStore({
    async getIndexerCheckpoint() { return null; },
    async listIndexerWalletAddresses() { return []; },
    async saveIndexerCheckpoint() { checkpointWrites++; }
  }, first);
  await assert.rejects(() => guardedStore.saveIndexerCheckpoint({}), /lease (?:is not owned|was lost)/i);
  assert.equal(checkpointWrites, 0);
});

test("restarted worker waits for the previous lease to expire before resuming", async () => {
  let ownedBy = null;
  let expiresAt = 0;
  let currentTime = 100;
  const store = {
    async acquireIndexerWorkerLease(_network, _contract, ownerId, { leaseMs, now }) {
      if (ownedBy && expiresAt > now) return null;
      ownedBy = ownerId;
      expiresAt = now + leaseMs;
      return { ownerId, cursor:`${ownerId}:${expiresAt}` };
    },
    async renewIndexerWorkerLease() { return null; },
    async getIndexerWorkerLease() {
      return ownedBy ? {
        ownerId:ownedBy,
        expiresAt,
        status:expiresAt > currentTime ? "running" : "stale"
      } : null;
    },
    async releaseIndexerWorkerLease() { return false; }
  };
  const previous = createIndexerWorkerLease(store, {
    networkId:"testnet",
    contractId:TEST_CONTRACT,
    ownerId:"previous",
    leaseMs:1000,
    now:() => currentTime
  });
  const restarted = createIndexerWorkerLease(store, {
    networkId:"testnet",
    contractId:TEST_CONTRACT,
    ownerId:"restarted",
    leaseMs:1000,
    now:() => currentTime
  });
  assert.equal(await previous.acquire(), true);
  const previousExpiresAt = expiresAt;
  let waitCount = 0;

  await acquireOrWaitForIndexerWorkerLease(
    restarted,
    store,
    "testnet",
    TEST_CONTRACT,
    {
      now:() => currentTime,
      sleep:async delay => { currentTime += delay; },
      onWait() { waitCount++; }
    }
  );
  assert.ok(waitCount > 0);
  assert.ok(currentTime >= previousExpiresAt);
  assert.equal(ownedBy, "restarted");
});

test("worker retry backoff is exponential and capped", async () => {
  assert.equal(getFailureBackoffMs(1), 15000);
  assert.equal(getFailureBackoffMs(2), 30000);
  assert.equal(getFailureBackoffMs(20), 300000);
});

test("worker schedules catch-up quickly and graceful shutdown waits for its active batch", async () => {
  const events = [];
  const timeouts = new Map();
  const intervals = new Map();
  let nextTimerId = 0;
  const timers = {
    setTimeout(callback, delay) {
      const id = ++nextTimerId;
      timeouts.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) { timeouts.delete(id); },
    setInterval(callback, delay) {
      const id = ++nextTimerId;
      intervals.set(id, { callback, delay });
      return id;
    },
    clearInterval(id) { intervals.delete(id); }
  };
  let finishCycle;
  const cycleGate = new Promise(resolve => { finishCycle=resolve; });
  const runtime = createWorkerRuntime({
    async processBoundedCycle() {
      events.push("cycle-start");
      await cycleGate;
      events.push("cycle-finish");
      return { status:"Indexed", batches:1 };
    },
    notifications:null,
    lease:{
      async heartbeat(update) { events.push(`heartbeat:${update.state}`); },
      async release() { events.push("release"); }
    },
    timers,
    now:() => "2026-12-28T12:00:00.000Z",
    logger:{ info() {}, error() {} }
  });

  const starting = runtime.start();
  await new Promise(resolve => setImmediate(resolve));
  const stopping = runtime.stop();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(events.includes("release"), false);
  finishCycle();
  await Promise.all([starting, stopping]);
  assert.ok(events.indexOf("cycle-finish") < events.indexOf("release"));
  assert.equal(timeouts.size, 0);
  assert.equal(intervals.size, 0);
});

test("worker schedules another bounded cycle promptly while catching up", async () => {
  const timeouts = new Map();
  let nextTimerId = 0;
  const runtime = createWorkerRuntime({
    async processBoundedCycle() {
      return { status:"Batch limit reached", batches:20 };
    },
    notifications:null,
    lease:{
      async heartbeat() {},
      async release() {}
    },
    timers:{
      setTimeout(callback, delay) {
        const id = ++nextTimerId;
        timeouts.set(id, { callback, delay });
        return id;
      },
      clearTimeout(id) { timeouts.delete(id); },
      setInterval() { return ++nextTimerId; },
      clearInterval() {}
    },
    logger:{ info() {}, error() {} }
  });
  await runtime.start();
  assert.ok([...timeouts.values()].some(timer => timer.delay === CATCH_UP_INTERVAL_MS));
  await runtime.stop();
  assert.equal(timeouts.size, 0);
});

test("invalid checkpoint cursor safely reprocesses the last completed ledger", async () => {
  const store = createStore();
  await store.saveIndexerCheckpoint({
    networkId:"testnet",
    contractId:TEST_CONTRACT,
    ledger:100,
    cursor:"invalid"
  });
  let received;
  const rpc = {
    async getLatestLedger() { return { sequence:1200 }; },
    async getEvents(request) { received=request; return { events:[], cursor:null }; }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1 });
  const result = await indexer.runOnce();
  assert.equal(result.status, "Indexed");
  assert.equal(received.startLedger, 100);
  assert.equal(received.endLedger, 1100);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).cursor, "gtpot-indexer-v2:checkpoint");
});

test("indexer status reports legacy continuation without starting a scan", async () => {
  const store = createStore();
  await store.saveIndexerCheckpoint({
    networkId:"testnet",
    contractId:TEST_CONTRACT,
    ledger:0,
    cursor:'gtpot-indexer-v1:{"startLedger":1,"endLedger":100,"cursor":"cursor-a","seenCursors":["cursor-a"]}'
  });
  let calls = 0;
  const rpc = {
    async getLatestLedger() { calls++; return { sequence:100 }; },
    async getEvents() { calls++; return { events:[], cursor:null }; }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1 });
  const status = await indexer.getStatus();
  assert.equal(status.status, "Continuation pending");
  assert.equal(status.continuation.cursor, "cursor-a");
  assert.equal(calls, 0);
});

test("waiting-ledger cursors return promptly and reject a repeated cursor on resume", async () => {
  const store = createStore();
  const rpc = {
    async getLatestLedger() { return { sequence:100 }; },
    async getEvents() { return { events:[], cursor:"waiting-same", scanStatus:"WAITING_FOR_LEDGERS" }; }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1, sleep:async()=>{} });
  assert.equal((await indexer.runOnce()).status, "Waiting for ledger");
  await assert.rejects(() => indexer.runOnce(), /repeated cursor while waiting/i);
  assert.equal(store.checkpoints.get(`testnet:${TEST_CONTRACT}`).ledger, 0);
});

test("empty event pages complete and checkpoint safely", async () => {
  const store = createStore();
  const rpc = {
    async getLatestLedger() { return { sequence:30 }; },
    async getEvents() { return { events:[], cursor:null }; }
  };
  const indexer = new SorobanIndexer({ rpcUrl:"mock://rpc", contractId:TEST_CONTRACT, store, rpc, retries:1 });
  const result = await indexer.runOnce();
  assert.equal(result.status, "Indexed");
  const checkpoint = store.checkpoints.get(`testnet:${TEST_CONTRACT}`);
  assert.equal(checkpoint.ledger, 30);
  assert.ok(Number.isFinite(Date.parse(checkpoint.updated_at)));
});

test("incomplete event scans do not advance the last successful checkpoint time", async () => {
  const store = createStore();
  const rpc = {
    async getLatestLedger() { return { sequence:100 }; },
    async getEvents() { return { events:[{ id:"event-1", ledger:100 }], cursor:"next-page" }; }
  };
  const indexer = new SorobanIndexer({
    rpcUrl:"mock://rpc",
    contractId:TEST_CONTRACT,
    store,
    rpc,
    retries:1,
    pageLimit:1,
    maxPages:1
  });

  const result = await indexer.runOnce();
  assert.equal(result.status, "Batch limit reached");
  assert.equal(
    Object.prototype.hasOwnProperty.call(
      store.checkpoints.get(`testnet:${TEST_CONTRACT}`),
      "updated_at"
    ),
    false
  );
});

test("initial incomplete checkpoint does not report the database row default as a success time", async () => {
  const store = createStore();
  await store.saveIndexerCheckpoint({
    networkId:"testnet",
    contractId:TEST_CONTRACT,
    ledger:0,
    cursor:'gtpot-indexer-v2:{"startLedger":1,"endLedgerExclusive":101,"groupIndex":0,"walletSetHash":"empty"}',
    updated_at:"2026-12-28T12:00:00.000Z"
  });
  const indexer = new SorobanIndexer({
    rpcUrl:"mock://rpc",
    contractId:TEST_CONTRACT,
    store,
    rpc:{},
    retries:1
  });

  assert.equal((await indexer.getStatus()).lastSuccessfulAt, null);
});

test("notification worker deduplicates processing and retries failures", async () => {
  const store = createStore();
  const worker = new NotificationService(store, {
    async send(notification) {
      if (notification.kind === "retry") throw new Error("temporary provider failure");
      return { status:"sent" };
    }
  });
  const sent = await worker.notify("GTEST", "sent", "Sent", "Body");
  const retry = await worker.notify("GTEST", "retry", "Retry", "Body");
  const result = await worker.processOne();
  assert.equal(result.processed, 1);
  assert.equal(store.outbox.get(sent.id).status, "sent");
  assert.equal(store.outbox.get(retry.id).status, "pending");
  assert.match(store.outbox.get(retry.id).lastError, /temporary provider failure/);
});

test("notification outbox remains pending without a configured provider", async () => {
  const store = createStore();
  const worker = new NotificationService(store, null);
  const notification = await worker.notify("GTEST", "pending", "Pending", "Body");

  const result = await worker.processOne();
  assert.deepEqual(result, { processed:0, skipped:true, reason:"provider_not_configured" });
  assert.equal(store.outbox.get(notification.id).status, "pending");
});

test("indexed native XLM transfers notify only tracked wallets idempotently", async () => {
  const creator = "GDRVQBMODKP6W7IHDB4AJL7EOFIQ2WXC7SYHOEOCKGAL5WM25NTY2OGP";
  const member = "GC4RR76WCMZ6N74UKZNCVFKMSPDZ3AORBT6Z36EHFEGBZFJGIZFQ4TI2";
  const contract = "CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH";
  const store = createStore([creator, member]);
  const deliveries = [];
  const notifications = new NotificationService(store, {
    async send(notification) {
      deliveries.push(notification);
      return { status:"delivered" };
    }
  });
  const events = [
    {
      eventId:"deposit-event",
      txHash:"aa".repeat(32),
      topic:[{ symbol:"transfer" }, { address:creator }, { address:contract }, { string:"native" }],
      value:{ i128:"10000000" }
    },
    {
      eventId:"payout-event",
      txHash:"bb".repeat(32),
      topic:[{ symbol:"transfer" }, { address:contract }, { address:member }, { string:"native" }],
      value:{ i128:"25000000" }
    },
    {
      eventId:"fee-event",
      txHash:"cc".repeat(32),
      topic:[{ symbol:"fee" }, { address:creator }],
      value:{ i128:"100" }
    }
  ];

  assert.deepEqual(await notifications.processIndexedEvents(events), { events:3, generated:2 });
  assert.equal(store.notifications.size, 2);
  assert.equal(store.outbox.size, 2);
  assert.deepEqual(await notifications.processOne(), { processed:2 });
  assert.equal(deliveries.length, 2);
  assert.equal([...store.outbox.values()].every(item => item.status === "sent"), true);
  assert.ok([...store.notifications.values()].some(item =>
    item.walletAddress === creator && item.title === "XLM transfer sent" && item.body.includes("1 XLM")));
  assert.ok([...store.notifications.values()].some(item =>
    item.walletAddress === member && item.title === "XLM transfer received" && item.body.includes("2.5 XLM")));

  await notifications.processIndexedEvents(events);
  assert.equal(store.notifications.size, 2);
  assert.equal(store.outbox.size, 2);
  assert.equal([...store.outbox.values()].every(item => item.status === "sent"), true);
});
