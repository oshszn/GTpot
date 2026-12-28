const assert = require("node:assert/strict");
const test = require("node:test");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  mapPotRow,
  mapTransactionRow,
  mapIndexedEventRow,
  getIndexerWorkerLeaseFrom,
  acquireIndexerWorkerLeaseFrom,
  renewIndexerWorkerLeaseFrom,
  releaseIndexerWorkerLeaseFrom,
  saveIndexerCheckpointFrom,
  listTransactionsFrom,
  createAuthChallengeRepository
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

test("Supabase checkpoint upserts only refresh updated_at after a completed scan", async () => {
  const writes = [];
  const client = {
    from(table) {
      assert.equal(table, "gtpot_indexer_checkpoints");
      const query = {
        upsert(row) {
          writes.push(row);
          this.row = row;
          return this;
        },
        select() { return this; },
        async single() { return { data:this.row, error:null }; }
      };
      return query;
    }
  };
  const checkpoint = {
    networkId:"testnet",
    contractId:"C".repeat(56),
    ledger:100,
    cursor:"gtpot-indexer-v2:pending"
  };

  await saveIndexerCheckpointFrom(client, checkpoint);
  assert.equal(Object.prototype.hasOwnProperty.call(writes[0], "updated_at"), false);

  const completedAt = "2026-12-28T12:00:00.000Z";
  await saveIndexerCheckpointFrom(client, { ...checkpoint, updated_at:completedAt });
  assert.equal(writes[1].updated_at, completedAt);
});

class SupabaseIndexerLeaseQuery {
  constructor(rows) {
    this.rows = rows;
    this.filters = [];
    this.operation = "select";
  }

  select(columns) {
    this.columns = columns.split(",");
    return this;
  }

  insert(row) {
    this.operation = "insert";
    this.row = row;
    return this;
  }

  update(row) {
    this.operation = "update";
    this.row = row;
    return this;
  }

  eq(column, value) {
    this.filters.push(row => row[column] === value);
    return this;
  }

  is(column, value) {
    this.filters.push(row => row[column] === value);
    return this;
  }

  maybeSingle() {
    return Promise.resolve(this.execute());
  }

  execute() {
    const key = row => `${row.network_id}:${row.contract_id}`;
    if (this.operation === "insert") {
      const rowKey = key(this.row);
      if (this.rows.has(rowKey)) {
        return { data:null, error:{ code:"23505", message:"duplicate key" } };
      }
      this.rows.set(rowKey, this.row);
      return { data:this.project(this.row), error:null };
    }

    const row = [...this.rows.values()].find(candidate =>
      this.filters.every(matches => matches(candidate)));
    if (!row) return { data:null, error:null };
    if (this.operation === "update") {
      Object.assign(row, this.row);
    }
    return { data:this.project(row), error:null };
  }

  project(row) {
    if (!this.columns) return row;
    return Object.fromEntries(this.columns.map(column => [column, row[column]]));
  }
}

function createIndexerLeaseClient() {
  const rows = new Map();
  return {
    rows,
    from(table) {
      assert.equal(table, "gtpot_indexer_checkpoints");
      return new SupabaseIndexerLeaseQuery(rows);
    }
  };
}

test("Supabase worker lease admits one owner, expires safely, and leaves the checkpoint row separate", async () => {
  const client = createIndexerLeaseClient();
  const checkpointKey = `testnet:${"C".repeat(56)}`;
  client.rows.set(checkpointKey, {
    network_id:"testnet",
    contract_id:"C".repeat(56),
    ledger:123,
    cursor:"gtpot-indexer-v2:checkpoint",
    updated_at:"2026-12-24T00:00:00.000Z"
  });
  const acquire = ownerId => acquireIndexerWorkerLeaseFrom(
    client,
    "testnet",
    "C".repeat(56),
    ownerId,
    { leaseMs:1000, now:100 }
  );
  const owners = await Promise.all([acquire("worker-a"), acquire("worker-b")]);
  const owner = owners.find(Boolean);
  assert.ok(owner);
  assert.equal(owners.filter(Boolean).length, 1);
  assert.equal((await getIndexerWorkerLeaseFrom(client, "testnet", "C".repeat(56), 101)).status, "running");

  const renewed = await renewIndexerWorkerLeaseFrom(
    client,
    "testnet",
    "C".repeat(56),
    owner.ownerId,
    owner.cursor,
    { state:"idle", lastCycleStatus:"Indexed" },
    { leaseMs:1000, now:200 }
  );
  assert.equal(renewed.lastCycleStatus, "Indexed");
  assert.equal(renewed.expiresAt, 1200);
  assert.equal((await getIndexerWorkerLeaseFrom(client, "testnet", "C".repeat(56), 1201)).status, "stale");
  assert.equal(client.rows.get(checkpointKey).ledger, 123);
  assert.equal(client.rows.get(checkpointKey).updated_at, "2026-12-24T00:00:00.000Z");
  assert.equal(
    await releaseIndexerWorkerLeaseFrom(
      client,
      "testnet",
      "C".repeat(56),
      owner.ownerId,
      owner.cursor,
      { now:1202 }
    ),
    false
  );

  const replacement = await acquireIndexerWorkerLeaseFrom(
    client,
    "testnet",
    "C".repeat(56),
    "worker-c",
    { leaseMs:1000, now:1201 }
  );
  assert.equal(replacement.ownerId, "worker-c");
  assert.equal(
    await releaseIndexerWorkerLeaseFrom(
      client,
      "testnet",
      "C".repeat(56),
      replacement.ownerId,
      replacement.cursor,
      { now:1300 }
    ),
    true
  );
  const released = await getIndexerWorkerLeaseFrom(client, "testnet", "C".repeat(56), 1301);
  assert.equal(released.status, "stopped");
});

class SupabaseChallengeQuery {
  constructor(rows) {
    this.rows = rows;
    this.filters = [];
    this.operation = null;
  }

  delete() {
    this.operation = "delete";
    return this;
  }

  upsert(row, options) {
    this.operation = "upsert";
    this.row = row;
    this.options = options;
    return this;
  }

  eq(column, value) {
    this.filters.push(row => row[column] === value);
    return this;
  }

  lt(column, value) {
    this.filters.push(row => row[column] < value);
    return this;
  }

  select(columns) {
    this.columns = columns.split(",");
    return this;
  }

  maybeSingle() {
    return Promise.resolve(this.execute());
  }

  then(resolve, reject) {
    return Promise.resolve(this.execute()).then(resolve, reject);
  }

  execute() {
    if (this.operation === "upsert") {
      assert.equal(this.options.onConflict, "flow_token_hash,wallet_address");
      this.rows.set(`${this.row.flow_token_hash}:${this.row.wallet_address}`, this.row);
      return { data:null, error:null };
    }

    const matches = [...this.rows.entries()].filter(([, row]) =>
      this.filters.every(matchesRow => matchesRow(row)));
    if (this.columns) {
      const [key, row] = matches[0] || [];
      if (key) this.rows.delete(key);
      return {
        data:row ? Object.fromEntries(this.columns.map(column => [column, row[column]])) : null,
        error:null
      };
    }
    for (const [key] of matches) this.rows.delete(key);
    return { data:null, error:null };
  }
}

function createSupabaseChallengeMock() {
  const rows = new Map();
  const client = {
    rows,
    rateLimitCall:null,
    async rpc(name, parameters) {
      client.rateLimitCall = { name, parameters };
      return { data:true, error:null };
    },
    from(table) {
      assert.equal(table, "gtpot_auth_challenges");
      return new SupabaseChallengeQuery(rows);
    }
  };
  return client;
}

test("Supabase challenges hash flow cookies and are consumed once", async () => {
  const client = createSupabaseChallengeMock();
  const repository = createAuthChallengeRepository(client);
  const flowToken = "private-flow-token";
  const address = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

  await repository.createAuthChallenge(flowToken, address, "challenge-xdr", Date.now() + 300000);
  const [first, concurrent] = await Promise.all([
    repository.consumeAuthChallenge(flowToken, address),
    repository.consumeAuthChallenge(flowToken, address)
  ]);

  assert.equal(Number(Boolean(first)) + Number(Boolean(concurrent)), 1);
  assert.equal((first || concurrent).transaction, "challenge-xdr");
  assert.equal(client.rows.size, 0);
  assert.equal([...client.rows.keys()].some(key => key.includes(flowToken)), false);
});

test("Supabase challenge rate limits use the persistent database function", async () => {
  const client = createSupabaseChallengeMock();
  const repository = createAuthChallengeRepository(client);
  const clientHash = crypto.createHash("sha256").update("test-client").digest("hex");

  assert.equal(await repository.consumeAuthChallengeRateLimit(clientHash), true);
  assert.deepEqual(client.rateLimitCall, {
    name:"gtpot_consume_auth_challenge_rate_limit",
    parameters:{ p_client_hash:clientHash }
  });
});

test("Supabase rate-limit migration bounds indexed expiry cleanup", () => {
  const migrationPath = path.join(
    __dirname,
    "..",
    "supabase",
    "migrations",
    "20261228143000_gtpot_auth_challenge_rate_limits.sql"
  );
  const challengeMigrationPath = path.join(
    __dirname,
    "..",
    "supabase",
    "migrations",
    "20261228135000_gtpot_sep10_auth_challenges.sql"
  );
  const migration = fs.readFileSync(migrationPath, "utf8");
  const challengeMigration = fs.readFileSync(challengeMigrationPath, "utf8");

  assert.match(migration, /create index if not exists gtpot_auth_challenge_rate_limits_expires_at_idx/i);
  assert.match(challengeMigration, /create index if not exists gtpot_auth_challenges_expires_at_idx/i);
  assert.match(migration, /on conflict \(client_hash\) do update/i);
  assert.match(migration, /security definer[\s\S]*set search_path = ''/i);
  assert.equal((migration.match(/limit 100/gi) || []).length, 2);
  assert.match(migration, /return v_request_count <= 10/i);
});
