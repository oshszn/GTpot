const assert = require("node:assert/strict");
const test = require("node:test");
const { getContractConfig } = require("../contract-config");
const { SorobanAdapter, METHODS, memberContributionLedgerKey } = require("../soroban-adapter");
const { parseXlmToStroops, lifecycleStatus } = require("../server");

test("contract configuration rejects mismatched native SAC", () => {
  assert.throws(() => getContractConfig({
    GTPOT_STELLAR_NETWORK:"testnet",
    GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org",
    GTPOT_NATIVE_XLM_SAC:"CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA"
  }), /does not match canonical/);
});

test("contract configuration accepts canonical Testnet SAC", () => {
  const config = getContractConfig({
    GTPOT_STELLAR_NETWORK:"testnet",
    GTPOT_TESTNET_RPC_URL:"https://soroban-testnet.stellar.org"
  });
  assert.equal(config.networkId, "testnet");
  assert.equal(config.sac, "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC");
});

test("typed adapter exposes only the production contract operations", () => {
  for (const method of [
    "initialize","create_pot","invite_member","revoke_invitation","join_pot","start_round",
    "contribute","execute_payout","request_exit","approve_exit","start_election","vote_curator",
    "propose_failure","confirm_failure","claim_refund","burn_pot","get_pot","get_refund"
  ]) assert.ok(METHODS[method]);
  assert.equal(METHODS.not_a_method, undefined);
});

test("numeric contract lifecycle values map to application Pot statuses", () => {
  assert.equal(lifecycleStatus({ lifecycle:1 }), "Awaiting members");
  assert.equal(lifecycleStatus({ lifecycle:5 }), "Round completed");
  assert.equal(lifecycleStatus({ lifecycle:6 }), "Completed");
  assert.equal(lifecycleStatus({ lifecycle:{ name:"Ready" } }), "Ready to start");
});

test("XLM conversion preserves seven-decimal precision and rejects invalid stroop values", () => {
  assert.equal(parseXlmToStroops("1"), "10000000");
  assert.equal(parseXlmToStroops("1.1"), "11000000");
  assert.equal(parseXlmToStroops("0.0000001"), "1");
  assert.equal(parseXlmToStroops("0.5"), "5000000");
  assert.equal(parseXlmToStroops("1.00000001"), null);
  assert.equal(parseXlmToStroops("1e3"), null);
  assert.equal(parseXlmToStroops("922337203685.4775807"), "9223372036854775807");
  assert.equal(parseXlmToStroops("922337203685.4775808"), null);
});

test("member contribution status reads the exact persistent contract storage key", async () => {
  const member = require("@stellar/stellar-sdk").Keypair.random().publicKey();
  const config = {
    contractId:"CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH",
    rpcUrl:"https://soroban-testnet.stellar.org"
  };
  const key = memberContributionLedgerKey(config.contractId, "POT-A0000001", 2, member);
  const contractData = key.contractData;
  const enumValues = contractData.key.vec;
  assert.equal(contractData.key.type, "scvVec");
  assert.equal(enumValues[0].sym.toString(), "MemberContribution");
  assert.equal(enumValues[1].str.toString(), "POT-A0000001");
  assert.equal(enumValues[2].u32, 2);

  const adapter = new SorobanAdapter(config, {
    async getLedgerEntries(ledgerKey) {
      assert.equal(ledgerKey.contractData.key.vec[0].sym.toString(), "MemberContribution");
      return { entries:[{}] };
    }
  });
  assert.equal(await adapter.hasMemberContributed("POT-A0000001", 2, member), true);

  adapter.rpc.getLedgerEntries = async () => ({ entries:[] });
  assert.equal(await adapter.hasMemberContributed("POT-A0000001", 2, member), false);
  assert.throws(() => memberContributionLedgerKey(config.contractId, "bad", -1, member), /Invalid member contribution lookup/);
});
