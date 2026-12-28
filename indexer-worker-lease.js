const crypto = require("node:crypto");

const DEFAULT_LEASE_MS = 60_000;
const MAX_LEASE_WAIT_MS = 5_000;

function createIndexerWorkerLease(store, {
  networkId,
  contractId,
  ownerId = crypto.randomUUID(),
  leaseMs = DEFAULT_LEASE_MS,
  now = () => Date.now()
}) {
  if (!store || typeof store.acquireIndexerWorkerLease !== "function" ||
      typeof store.renewIndexerWorkerLease !== "function" ||
      typeof store.getIndexerWorkerLease !== "function" ||
      typeof store.releaseIndexerWorkerLease !== "function") {
    throw new Error("Shared indexer worker lease storage is unavailable.");
  }

  let currentLease = null;
  let queued = Promise.resolve();

  function serialize(operation) {
    const result = queued.then(operation, operation);
    queued = result.catch(() => {});
    return result;
  }

  return {
    ownerId,

    acquire() {
      return serialize(async () => {
        currentLease = await store.acquireIndexerWorkerLease(networkId, contractId, ownerId, {
          leaseMs,
          now:now()
        });
        return Boolean(currentLease);
      });
    },

    heartbeat(update = {}) {
      return serialize(async () => {
        if (!currentLease) throw new Error("Indexer worker lease is not owned.");
        const renewed = await store.renewIndexerWorkerLease(
          networkId,
          contractId,
          ownerId,
          currentLease.cursor,
          update,
          { leaseMs, now:now() }
        );
        if (!renewed) {
          currentLease = null;
          throw new Error("Indexer worker lease was lost.");
        }
        currentLease = renewed;
        return renewed;
      });
    },

    async assertOwned() {
      if (!currentLease) throw new Error("Indexer worker lease is not owned.");
      const observed = await store.getIndexerWorkerLease(networkId, contractId, now());
      if (!observed || observed.ownerId !== ownerId || observed.status !== "running") {
        currentLease = null;
        throw new Error("Indexer worker lease was lost.");
      }
      return true;
    },

    release() {
      return serialize(async () => {
        if (!currentLease) return false;
        try {
          return await store.releaseIndexerWorkerLease(
            networkId,
            contractId,
            ownerId,
            currentLease.cursor,
            { now:now() }
          );
        } finally {
          currentLease = null;
        }
      });
    }
  };
}

function createLeaseGuardedIndexerStore(store, lease) {
  return {
    getIndexerCheckpoint: (...args) => store.getIndexerCheckpoint(...args),
    listIndexerWalletAddresses: (...args) => store.listIndexerWalletAddresses(...args),
    async saveIndexerCheckpoint(checkpoint) {
      await lease.assertOwned();
      return store.saveIndexerCheckpoint(checkpoint);
    },
    async recordIndexedEvent(event) {
      await lease.assertOwned();
      return store.recordIndexedEvent(event);
    },
    async recordIndexedEvents(events) {
      await lease.assertOwned();
      return store.recordIndexedEvents(events);
    }
  };
}

async function acquireOrWaitForIndexerWorkerLease(
  lease,
  store,
  networkId,
  contractId,
  {
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
    now = () => Date.now(),
    onWait = () => {}
  } = {}
) {
  while (true) {
    if (await lease.acquire()) return true;
    const active = await store.getIndexerWorkerLease(networkId, contractId, now());
    if (active?.status === "running") {
      const delay = Math.max(1, Math.min(MAX_LEASE_WAIT_MS, active.expiresAt - now()));
      onWait(active);
      await sleep(delay);
    } else {
      await sleep(250);
    }
  }
}

module.exports = {
  DEFAULT_LEASE_MS,
  createIndexerWorkerLease,
  createLeaseGuardedIndexerStore,
  acquireOrWaitForIndexerWorkerLease
};
