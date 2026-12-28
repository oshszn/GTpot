const NETWORKS = {
  testnet: {
    id: "testnet",
    passphrase: "Test SDF Network ; September 2015",
    rpcUrl: process.env.GTPOT_TESTNET_RPC_URL || "https://soroban-testnet.stellar.org",
    sac: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
  },
  mainnet: {
    id: "mainnet",
    passphrase: "Public Global Stellar Network ; September 2015",
    rpcUrl: process.env.GTPOT_MAINNET_RPC_URL || "",
    sac: "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA"
  }
};

function getContractConfig(env = process.env, stellarSdk = null) {
  const StellarSdk = stellarSdk || require("@stellar/stellar-sdk");
  const networkId = (env.GTPOT_STELLAR_NETWORK || "testnet").toLowerCase();
  const network = NETWORKS[networkId];
  if (!network) throw new Error(`Unsupported GTPOT_STELLAR_NETWORK: ${networkId}`);
  if (networkId === "mainnet" && env.NODE_ENV !== "production") {
    throw new Error("Mainnet requires explicit production configuration.");
  }
  const contractId = env.GTPOT_CONTRACT_ID;
  const sac = env.GTPOT_NATIVE_XLM_SAC || network.sac;
  if (!network.rpcUrl) throw new Error(`RPC URL is required for ${networkId}.`);
  if (sac !== network.sac) throw new Error(`Configured SAC does not match canonical ${networkId} XLM SAC.`);
  if (contractId && !StellarSdk.StrKey.isValidContract(contractId)) {
    throw new Error("GTPOT_CONTRACT_ID is not a valid Soroban contract ID.");
  }
  return {
    networkId,
    passphrase: network.passphrase,
    rpcUrl: network.rpcUrl,
    sac,
    contractId: contractId || null
  };
}

module.exports = { NETWORKS, getContractConfig };
