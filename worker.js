require("dotenv").config({ path: require("node:path").join(__dirname, ".env.local") });
const store = require("./storage");
const { SorobanIndexer } = require("./soroban-indexer");
const { NotificationService } = require("./notifications");
const { getContractConfig } = require("./contract-config");
const {
  createIndexerWorkerLease,
  createLeaseGuardedIndexerStore,
  acquireOrWaitForIndexerWorkerLease
} = require("./indexer-worker-lease");

const INDEXER_INTERVAL_MS = 15_000;
const CATCH_UP_INTERVAL_MS = 500;
const NOTIFICATION_INTERVAL_MS = 5_000;
const LEASE_HEARTBEAT_INTERVAL_MS = 20_000;
const MAX_RETRY_BACKOFF_MS = 300_000;

function createBoundedCycle(indexer, maxBatches = 20, logger = console) {
  let running = false;
  return async function processBoundedCycle() {
    if (running) return { status:"Already running", batches:0 };
    running = true;
    let batches = 0;
    try {
      for (; batches < maxBatches; batches++) {
        let result;
        try {
          result = await indexer.runOnce();
        } catch (error) {
          logger.error("GTpot indexer cycle failed.", error.message);
          return { status:"Failed", batches, error:error.message };
        }
        if (["Current", "Already running", "Waiting for ledger", "Configuration pending"].includes(result.status)) {
          return { status:result.status, batches:batches + 1 };
        }
        if (result.status !== "Indexed" && result.status !== "Batch limit reached") {
          return { status:result.status, batches:batches + 1 };
        }
      }
      return { status:"Batch limit reached", batches };
    } finally {
      running = false;
    }
  };
}

function getFailureBackoffMs(failures, baseDelayMs = INDEXER_INTERVAL_MS) {
  const exponent = Math.max(0, Math.min(20, failures - 1));
  return Math.min(MAX_RETRY_BACKOFF_MS, baseDelayMs * (2 ** exponent));
}

function createWorkerRuntime({
  processBoundedCycle,
  notifications,
  lease,
  logger = console,
  timers = globalThis,
  now = () => new Date().toISOString(),
  onFatal = () => {}
}) {
  let stopRequested = false;
  let stopped = false;
  let cycleRunning = false;
  let indexerFailures = 0;
  let notificationFailures = 0;
  let indexerTimer = null;
  let notificationTimer = null;
  let heartbeatTimer = null;
  let cyclePromise = null;
  let notificationPromise = null;
  let shutdownPromise = null;
  let leaseLost = false;

  function clearTimeoutIfSet(timer) {
    if (timer !== null) timers.clearTimeout(timer);
  }

  function clearScheduledWork() {
    clearTimeoutIfSet(indexerTimer);
    clearTimeoutIfSet(notificationTimer);
    indexerTimer = null;
    notificationTimer = null;
  }

  async function handleLeaseFailure(error) {
    if (leaseLost) return;
    leaseLost = true;
    stopRequested = true;
    stopped = true;
    clearScheduledWork();
    if (heartbeatTimer !== null) timers.clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    logger.error("GTpot indexer worker lost its shared lease.", error.message);
    await onFatal(error);
  }

  async function heartbeat() {
    if (stopped || leaseLost) return;
    try {
      await lease.heartbeat({
        state:stopRequested ? "stopping" : cycleRunning ? "running" : "idle",
        consecutiveFailures:indexerFailures
      });
    } catch (error) {
      await handleLeaseFailure(error);
    }
  }

  function scheduleIndexer(delay) {
    if (stopRequested || stopped || leaseLost) return;
    indexerTimer = timers.setTimeout(() => {
      indexerTimer = null;
      cyclePromise = runIndexerCycle();
    }, delay);
  }

  async function runIndexerCycle() {
    if (stopRequested || stopped || leaseLost) return null;
    cycleRunning = true;
    let result;
    try {
      await lease.heartbeat({ state:"running", consecutiveFailures:indexerFailures });
      result = await processBoundedCycle();
    } catch (error) {
      result = { status:"Failed", batches:0, error:error.message };
      logger.error("GTpot indexer cycle failed.", error.message);
    }

    if (result.status === "Failed") indexerFailures++;
    else indexerFailures = 0;

    try {
      await lease.heartbeat({
        state:stopRequested ? "stopping" :
          result.status === "Failed" ? "backoff" : "idle",
        lastCycleAt:now(),
        lastCycleStatus:result.status,
        consecutiveFailures:indexerFailures,
        lastError:result.status === "Failed" ? result.error || "Indexer cycle failed." : null
      });
    } catch (error) {
      cycleRunning = false;
      await handleLeaseFailure(error);
      return result;
    }
    cycleRunning = false;

    logger.info(
      `GTpot indexer cycle status=${result.status} batches=${result.batches ?? 0}` +
      (result.checkpoint ? ` checkpoint=${result.checkpoint}` : "")
    );
    if (result.status === "Batch limit reached") {
      scheduleIndexer(CATCH_UP_INTERVAL_MS);
    } else if (result.status === "Failed") {
      scheduleIndexer(getFailureBackoffMs(indexerFailures));
    } else {
      scheduleIndexer(INDEXER_INTERVAL_MS);
    }
    return result;
  }

  function scheduleNotifications(delay) {
    if (stopRequested || stopped || leaseLost || !notifications) return;
    notificationTimer = timers.setTimeout(() => {
      notificationTimer = null;
      notificationPromise = runNotificationCycle();
    }, delay);
  }

  async function runNotificationCycle() {
    if (stopRequested || stopped || leaseLost || !notifications) return null;
    try {
      await notifications.processOne(20);
      notificationFailures = 0;
    } catch (error) {
      notificationFailures++;
      logger.error("GTpot notification cycle failed.", error.message);
    }
    const delay = notificationFailures
      ? getFailureBackoffMs(notificationFailures, NOTIFICATION_INTERVAL_MS)
      : NOTIFICATION_INTERVAL_MS;
    scheduleNotifications(delay);
    return { status:notificationFailures ? "Failed" : "Processed" };
  }

  async function start() {
    if (heartbeatTimer !== null) throw new Error("GTpot worker runtime has already started.");
    await lease.heartbeat({ state:"starting", consecutiveFailures:0 });
    heartbeatTimer = timers.setInterval(() => { void heartbeat(); }, LEASE_HEARTBEAT_INTERVAL_MS);
    scheduleNotifications(NOTIFICATION_INTERVAL_MS);
    cyclePromise = runIndexerCycle();
    await cyclePromise;
    return this;
  }

  function stop() {
    if (shutdownPromise) return shutdownPromise;
    stopRequested = true;
    clearScheduledWork();
    shutdownPromise = (async () => {
      if (!leaseLost) {
        try {
          await lease.heartbeat({ state:"stopping", consecutiveFailures:indexerFailures });
        } catch (error) {
          await handleLeaseFailure(error);
        }
      }
      await Promise.all([cyclePromise, notificationPromise].filter(Boolean));
      if (heartbeatTimer !== null) timers.clearInterval(heartbeatTimer);
      heartbeatTimer = null;
      stopped = true;
      if (!leaseLost) await lease.release();
    })();
    return shutdownPromise;
  }

  return { start, stop };
}

async function main({
  activeStore = store,
  env = process.env,
  registerSignals = true,
  logger = console
} = {}) {
  const config = getContractConfig(env);
  if (!config.contractId) {
    throw new Error("GTPOT_CONTRACT_ID is required to start the indexer worker.");
  }
  if (!activeStore.isSupabaseConfigured) {
    throw new Error("The indexing worker requires shared Supabase storage for its cross-process lease.");
  }

  const lease = createIndexerWorkerLease(activeStore, {
    networkId:config.networkId,
    contractId:config.contractId
  });
  let waitLogged = false;
  await acquireOrWaitForIndexerWorkerLease(
    lease,
    activeStore,
    config.networkId,
    config.contractId,
    {
      onWait() {
        if (waitLogged) return;
        waitLogged = true;
        logger.info(`GTpot indexer worker waiting for the active ${config.networkId} lease to expire.`);
      }
    }
  );

  const notifications = new NotificationService(activeStore);
  const guardedStore = createLeaseGuardedIndexerStore(activeStore, lease);
  const indexer = new SorobanIndexer({
    rpcUrl:config.rpcUrl,
    contractId:config.contractId,
    networkId:config.networkId,
    store:guardedStore,
    onEvents:async events => {
      await lease.assertOwned();
      return notifications.processIndexedEvents(events);
    }
  });
  const runtime = createWorkerRuntime({
    processBoundedCycle:createBoundedCycle(indexer, 20, logger),
    notifications,
    lease,
    logger,
    onFatal:error => {
      logger.error("GTpot worker is stopping after a lease failure.", error.message);
      process.exitCode = 1;
    }
  });
  const removeSignalHandlers = () => {
    process.removeListener("SIGINT", handleSignal);
    process.removeListener("SIGTERM", handleSignal);
  };
  const handleSignal = () => {
    runtime.stop().then(removeSignalHandlers).catch(error => {
      logger.error("GTpot worker shutdown failed.", error.message);
      process.exitCode = 1;
    });
  };

  if (registerSignals) {
    process.once("SIGINT", handleSignal);
    process.once("SIGTERM", handleSignal);
  }
  try {
    await runtime.start();
  } catch (error) {
    removeSignalHandlers();
    await lease.release().catch(releaseError => {
      logger.error("GTpot worker could not release its startup lease.", releaseError.message);
    });
    throw error;
  }
  logger.info(`GTpot workers started for ${config.networkId}.`);
  return {
    status:"Started",
    async stop() {
      removeSignalHandlers();
      await runtime.stop();
    }
  };
}

if (require.main === module) {
  main().catch(error => {
    console.error("GTpot worker failed to start.", error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  main,
  createBoundedCycle,
  createWorkerRuntime,
  getFailureBackoffMs,
  INDEXER_INTERVAL_MS,
  CATCH_UP_INTERVAL_MS,
  NOTIFICATION_INTERVAL_MS,
  LEASE_HEARTBEAT_INTERVAL_MS
};
