let StellarSdk;

function loadSdk(stellarSdk = null) {
  StellarSdk = stellarSdk || StellarSdk || require("@stellar/stellar-sdk");
  return StellarSdk;
}

function memberContributionLedgerKey(contractId, potId, round, member) {
  loadSdk();
  if (typeof potId !== "string" || !potId ||
      !Number.isInteger(round) || round < 0 ||
      !StellarSdk.StrKey.isValidEd25519PublicKey(member)) {
    throw new Error("Invalid member contribution lookup.");
  }
  const { xdr } = StellarSdk;
  const key = xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("MemberContribution"),
    xdr.ScVal.scvString(potId),
    xdr.ScVal.scvU32(round),
    StellarSdk.Address.fromString(member).toScVal()
  ]);
  return xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract:StellarSdk.Address.fromString(contractId).toScAddress(),
    key,
    durability:xdr.ContractDataDurability.persistent
  }));
}

function scVal(value, type) {
  if (type === "address") return StellarSdk.Address.fromString(value).toScVal();
  if (type === "string") return StellarSdk.nativeToScVal(value, { type: "string" });
  if (type === "i128") return StellarSdk.nativeToScVal(BigInt(value), { type: "i128" });
  if (type === "u32") return StellarSdk.nativeToScVal(Number(value), { type: "u32" });
  if (type === "bool") return StellarSdk.nativeToScVal(Boolean(value), { type: "bool" });
  if (type === "network") return StellarSdk.nativeToScVal(Number(value), { type: "u32" });
  throw new Error(`Unsupported Soroban argument type: ${type}`);
}

const METHODS = {
  initialize: [
    ["initializer", "address"],
    ["network", "network"],
    ["sac", "address"]
  ],
  create_pot: [
    ["pot_id", "string"],
    ["name", "string"],
    ["fixed_contribution", "i128"],
    ["configured_target", "u32"],
    ["creator", "address"]
  ],
  invite_member: [["pot_id", "string"], ["actor", "address"], ["invitee", "address"]],
  revoke_invitation: [["pot_id", "string"], ["actor", "address"], ["invitee", "address"]],
  join_pot: [["pot_id", "string"], ["invitee", "address"]],
  start_round: [["pot_id", "string"], ["actor", "address"]],
  contribute: [["pot_id", "string"], ["member", "address"], ["amount", "i128"], ["contribution_id", "u32"]],
  execute_payout: [["pot_id", "string"]],
  request_exit: [["pot_id", "string"], ["member", "address"]],
  approve_exit: [["pot_id", "string"], ["actor", "address"], ["member", "address"]],
  start_election: [["pot_id", "string"], ["initiator", "address"]],
  vote_curator: [["pot_id", "string"], ["election_id", "u32"], ["voter", "address"], ["candidate", "address"]],
  propose_failure: [["pot_id", "string"], ["initiator", "address"]],
  confirm_failure: [["pot_id", "string"], ["review_id", "u32"], ["member", "address"]],
  claim_refund: [["pot_id", "string"], ["member", "address"]],
  burn_pot: [["pot_id", "string"], ["actor", "address"]],
  get_pot: [["pot_id", "string"]],
  get_refund: [["pot_id", "string"], ["member", "address"]]
};

class SorobanAdapter {
  constructor(config, rpc = null, stellarSdk = null) {
    loadSdk(stellarSdk);
    if (!config.contractId) throw new Error("GTPOT_CONTRACT_ID is not configured.");
    this.config = config;
    this.contract = new StellarSdk.Contract(config.contractId);
    this.rpc = rpc || new StellarSdk.rpc.Server(config.rpcUrl, { allowHttp: config.rpcUrl.startsWith("http://") });
  }

  argumentTypes(method) {
    if (!METHODS[method]) throw new Error(`Unsupported GTpot contract method: ${method}`);
    return METHODS[method];
  }

  operation(method, args) {
    const types = this.argumentTypes(method);
    if (types.length !== args.length) {
      throw new Error(`${method} expects ${types.length} arguments.`);
    }
    return this.contract.call(method, ...types.map(([name, type], index) => scVal(args[index], type)));
  }

  async prepare(method, args, source) {
    if (!StellarSdk.StrKey.isValidEd25519PublicKey(source)) throw new Error("Invalid source account.");
    const account = await this.rpc.getAccount(source);
    const tx = new StellarSdk.TransactionBuilder(account, {
      fee: "100",
      networkPassphrase: this.config.passphrase
    })
      .addOperation(this.operation(method, args))
      .setTimeout(30)
      .build();
    return this.rpc.prepareTransaction(tx);
  }

  async simulate(method, args, source) {
    const prepared = await this.prepare(method, args, source);
    return this.rpc.simulateTransaction(prepared);
  }

  async read(method, args, source) {
    const simulated = await this.simulate(method, args, source);
    if (!simulated.result || !simulated.result.retval) {
      throw new Error("Contract read returned no result.");
    }
    return StellarSdk.scValToNative(simulated.result.retval);
  }

  async send(signedXdr) {
    const tx = StellarSdk.TransactionBuilder.fromXDR(signedXdr, this.config.passphrase);
    return this.rpc.sendTransaction(tx);
  }

  async getTransaction(hash) {
    return this.rpc.getTransaction(hash);
  }

  async getLedgerEntries(entries) {
    return this.rpc.getLedgerEntries(...entries);
  }

  async hasMemberContributed(potId, round, member) {
    const key = memberContributionLedgerKey(this.config.contractId, potId, round, member);
    const response = await this.getLedgerEntries([key]);
    return Array.isArray(response.entries) && response.entries.length > 0;
  }
}

module.exports = { SorobanAdapter, METHODS, memberContributionLedgerKey };
