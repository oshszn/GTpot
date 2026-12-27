const assert = require("node:assert/strict");
const test = require("node:test");
const {
  mapPotRow,
  mapTransactionRow,
  mapIndexedEventRow,
  listTransactionsFrom
} = require("../storage-supabase");

test("Supabase pot rows map to the canonical application record shape", () => {
  assert.deepEqual(mapPotRow({
    pot_id:"POT-A0000001",
    name:"Circle",
    owner_address:"GOWNER",
    members:["GOWNER"],
    status:"Awaiting members",
    target_count:3,
    fixed_contribution:10000000,
    contribution_frequency:"14d",
    schedule_anchor_round:1,
    schedule_anchor_at:"2026-12-24T00:00:02Z",
    on_chain:true,
    created_at:"2026-12-24T00:00:00Z",
    updated_at:"2026-12-24T00:00:01Z"
  }), {
    potId:"POT-A0000001",
    name:"Circle",
    ownerAddress:"GOWNER",
    members:["GOWNER"],
    status:"Awaiting members",
    targetCount:3,
    fixedContribution:10000000,
    contributionFrequency:"14d",
    scheduleAnchorRound:1,
    scheduleAnchorAt:"2026-12-24T00:00:02Z",
    onChain:true,
    createdAt:"2026-12-24T00:00:00Z",
    updatedAt:"2026-12-24T00:00:01Z"
  });
});

test("legacy Supabase pot rows with null schedule metadata remain readable", () => {
  const pot = mapPotRow({
    pot_id:"POT-A0000002",
    name:"Legacy Pot",
    owner_address:"GOWNER",
    members:["GOWNER"],
    status:"Awaiting members",
    target_count:3,
    fixed_contribution:10000000,
    contribution_frequency:null,
    schedule_anchor_round:null,
    schedule_anchor_at:null,
    on_chain:true
  });

  assert.equal(pot.potId, "POT-A0000002");
  assert.equal(pot.contributionFrequency, null);
  assert.equal(pot.scheduleAnchorRound, null);
  assert.equal(pot.scheduleAnchorAt, null);
});

test("Supabase transaction rows preserve the authenticated wallet and Pot ID fields", () => {
  assert.deepEqual(mapTransactionRow({
    id:"tx-id",
    wallet_address:"GWALLET",
    pot_id:"POT-A0000001",
    method:"create_pot",
    status:"Prepared",
    hash:null,
    xdr:"prepared-xdr",
    created_at:"2026-12-24T00:00:00Z",
    updated_at:"2026-12-24T00:00:01Z"
  }), {
    id:"tx-id",
    walletAddress:"GWALLET",
    potId:"POT-A0000001",
    method:"create_pot",
    status:"Prepared",
    hash:null,
    xdr:"prepared-xdr",
    createdAt:"2026-12-24T00:00:00Z",
    updatedAt:"2026-12-24T00:00:01Z"
  });
});

test("Supabase transaction listing selects the wallet address used for reconciliation", async () => {
  const calls = [];
  const resultRow = {
    id:"tx-id",
    wallet_address:"GWALLET",
    pot_id:"POT-A0000001",
    method:"create_pot",
    status:"SUCCESS",
    hash:"a".repeat(64),
    created_at:"2026-12-24T00:00:00Z",
    updated_at:"2026-12-24T00:00:01Z"
  };
  const query = {
    select(fields) { calls.push(["select", fields]); return this; },
    eq(field, value) { calls.push(["eq", field, value]); return this; },
    order(field, options) { calls.push(["order", field, options]); return this; },
    limit(value) {
      calls.push(["limit", value]);
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve({ data:[resultRow], error:null }).then(resolve, reject);
    }
  };
  const client = {
    from(table) {
      calls.push(["from", table]);
      return query;
    }
  };

  const rows = await listTransactionsFrom(client, "GWALLET", "POT-A0000001", 100);
  const selectedFields = calls.find(([method]) => method === "select")[1];
  assert.match(selectedFields, /(^|,)wallet_address(,|$)/);
  assert.equal(rows[0].walletAddress, "GWALLET");
  assert.equal(rows[0].potId, "POT-A0000001");
});

test("indexed event rows expose only the transaction lookup fields", () => {
  assert.deepEqual(mapIndexedEventRow({
    event_id:"testnet:contract:tx:1",
    ledger:6441000,
    tx_hash:"a".repeat(64),
    raw:{ secret:"not selected" }
  }), {
    eventId:"testnet:contract:tx:1",
    ledger:6441000,
    txHash:"a".repeat(64)
  });
});
