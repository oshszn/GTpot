require("dotenv").config({ path: require("node:path").join(__dirname, ".env.local") });
const store = require("./storage");
const { SorobanIndexer } = require("./soroban-indexer");
const { NotificationService } = require("./notifications");
const { getContractConfig } = require("./contract-config");

function createBoundedCycle(indexer, maxBatches = 20) {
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
          console.error("GTpot indexer cycle failed.", error.message);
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

async function main() {
  const config = getContractConfig(process.env);
  const notifications = new NotificationService(store);
  const indexer = new SorobanIndexer({
    rpcUrl: config.rpcUrl,
    contractId: config.contractId,
    networkId: config.networkId,
    store,
    onEvents:events => notifications.processIndexedEvents(events)
  });
  const processBoundedCycle = createBoundedCycle(indexer);

  await processBoundedCycle();

  setInterval(async () => {
    await processBoundedCycle();
  }, 15_000);

  setInterval(async () => {
    try {
      await notifications.processOne(20);
    } catch (error) {
      console.error("GTpot notification cycle failed.", error.message);
    }
  }, 5_000);

  console.log(`GTpot workers started for ${config.networkId}.`);
}

if (require.main === module) main();

module.exports = { main, createBoundedCycle };
