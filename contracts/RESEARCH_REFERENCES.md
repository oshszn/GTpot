# Soroban and Stellar Research References

Official Stellar documentation, protocol references and relevant upstream project material consulted for the GTpot technical dossier. **Checked 2026-12-24.** These sources and network settings are versioned/live and must be rechecked before implementation or deployment.

## Platform, Rust and versions

| ID | Source | Relevance |
|---|---|---|
| R01 | [Stellar Rust contract dialect](https://developers.stellar.org/docs/learn/fundamentals/contract-development/rust-dialect) | Rust contract model, supported compiler/toolchain and Wasm target guidance |
| R02 | [Stellar software versions](https://developers.stellar.org/docs/networks/software-versions) | Network protocol and compatible software version records; warns Testnet can reset/change passphrases and incompatible SDKs may fail to upload |
| R21 | [Stellar CLI installation and documentation](https://developers.stellar.org/docs/tools/cli/install-cli) and [CLI command reference](https://developers.stellar.org/docs/tools/cli/stellar-cli) | CLI setup, build/deploy commands and contract utility commands |
| R26 | [Stellar networks](https://developers.stellar.org/docs/networks) | Network purpose, passphrases and Testnet operational context |

Repository observation, not an external source: the current Cargo workspace requests `soroban-sdk = "30"` and the lockfile resolves 30.1.0; the root `rust-toolchain.toml` selects unpinned `stable`. The official Protocol 30 Testnet table lists SDK 30.0.0 and Stellar CLI 30.0.1. The dossier does not change these files or claim compatibility; confirm the exact toolchain against the target network before a future implementation/deployment.

## Authorization, transactions and RPC

| ID | Source | Relevance |
|---|---|---|
| R03 | [Soroban authorization](https://developers.stellar.org/docs/learn/fundamentals/contract-development/authorization) | Host authorization, authorization trees, replay and invocation semantics |
| R04 | [Smart contract authorization starter guide](https://developers.stellar.org/docs/build/guides/auth/contract-authorization) | `require_auth`, argument scope, entry-point auth and cross-contract call considerations |
| R07 | [Cross-contract calls](https://developers.stellar.org/docs/build/guides/conventions/cross-contract) | Nested invocation behavior, error handling and failed-call semantics |
| R13 | [RPC `simulateTransaction`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/simulateTransaction) and [transaction simulation guide](https://developers.stellar.org/docs/learn/fundamentals/contract-development/contract-interactions/transaction-simulation) | Simulation, resource estimates, authorization and restoration data; simulation does not commit a transaction |
| R15 | [RPC `sendTransaction`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/sendTransaction) | Submission response semantics; accepted/pending is not confirmation |
| R16 | [RPC `getTransaction`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction) | Polling transaction status and interpreting `NOT_FOUND`, `SUCCESS` and `FAILED` |
| R12 | [RPC `getEvents`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents) | Event filtering, ledger cursor and bounded history/retention |
| R19 | [SEP-10: Stellar Web Authentication](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0010.md) | Normative separation of web-session ownership authentication from on-chain Soroban authorization |
| R28 | [Signing Soroban contract invocations](https://developers.stellar.org/docs/build/guides/transactions/signing-soroban-invocations) | Full transaction signing versus authorization-entry signing, source-account authorization and relayed/sponsored call implications |

## XLM, tokens, storage and events

| ID | Source | Relevance |
|---|---|---|
| R05 | [Stellar token interface](https://developers.stellar.org/docs/tokens/token-interface) | SEP-41 token methods and amount model |
| R06 | [Stellar Asset Contract](https://developers.stellar.org/docs/tokens/stellar-asset-contract) | Native XLM SAC behavior, transfers, token errors and account/contract balances |
| R14 | [Pay out from a contract](https://developers.stellar.org/docs/build/guides/tokens/pay-out-from-a-contract) | Failed recipient transfer behavior, atomic rollback, recorded obligations and direct transfers that bypass application logic |
| R08 | [Soroban state archival and TTL](https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival) | Temporary/persistent/instance lifetime, expiration, restoration and TTL extension |
| R09 | [Publishing contract events](https://developers.stellar.org/docs/build/guides/events/publish) | Structured event publishing and topics/data |
| R10 | [Contract error enums](https://developers.stellar.org/docs/build/guides/conventions/error-enum) | Stable structured contract errors and error handling conventions |
| R11 | [Errors and debugging](https://developers.stellar.org/docs/learn/fundamentals/contract-development/errors-and-debugging/index) | Diagnostic events and application-visible error interpretation |

## Testing, resources, security and operations

| ID | Source | Relevance |
|---|---|---|
| R17 | [Soroban contract testing](https://developers.stellar.org/docs/build/guides/testing/index) | Unit, integration and contract test setup |
| R18 | [Testing contract authorization](https://developers.stellar.org/docs/build/guides/testing/test-contract-auth) | Assertions about required authorization rather than relying only on mocked auth |
| R20 | [Soroban resource limits and fees](https://developers.stellar.org/docs/build/guides/fees/resource-limits) | Protocol resource/fee constraints; verify live values at implementation time |
| R23 | [Stellar security best practices](https://developers.stellar.org/docs/build/security-docs/index) and [threat modeling](https://developers.stellar.org/docs/build/security-docs/threat-modeling) | Threat model and security review preparation |
| R24 | [Contract upgrades](https://developers.stellar.org/docs/build/guides/conventions/upgrading-contracts) | Upgrade authorization and state migration considerations |
| R27 | [Soroban Verifier](https://sv.blocksmith.co/docs/) and [source repository](https://github.com/57blocks/soroban-verification-service) | Source/Wasm reproducibility verification; not a security audit |
| R29 | [Stellar asset amounts in contracts](https://developers.stellar.org/docs/learn/fundamentals/stellar-data-structures/assets#amounts-in-a-contract) | SAC uses `i128` stroops while classic account balances/transfers retain signed 64-bit limits |
| R30 | [RPC `getFeeStats`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getFeeStats) | Recent fee distribution estimates and latest ledger information |
| R31 | [Deploy a contract from installed Wasm using a deployer contract](https://developers.stellar.org/docs/build/guides/conventions/deploy-contract) and [deployer example](https://developers.stellar.org/docs/build/smart-contracts/example-contracts/deployer) | Contract-created instances, constructor arguments, deterministic addresses/salts, deployer authorization and code-hash trust |
| R32 | [Soroban contract lifecycle](https://developers.stellar.org/docs/learn/fundamentals/contract-development/contract-lifecycle) | Wasm/instance deployment, constructors, SDK/CLI build requirements, contract addresses and archived entries |
| R33 | [Deploy to Testnet](https://developers.stellar.org/docs/build/smart-contracts/getting-started/deploy-to-testnet) | User-signed/source-account deployment fees, secure CLI identity storage and Testnet reset guidance |

## Existing wallet integration

| ID | Source | Relevance |
|---|---|---|
| R22 | [Stellar Wallets Kit upstream project](https://github.com/Creit-Tech/Stellar-Wallets-Kit) | Wallet abstraction currently used in the project; validate exact installed version's Soroban signing support before integration |

## Verified technical findings

- The native XLM asset has its own Stellar Asset Contract and uses the token interface. XLM quantities are integer stroops (`i128` for contract token amounts), with seven decimal places. The SAC address must be derived for the selected network; there is no need to deploy the native SAC [R05, R06, R21].
- Soroban `require_auth` is the contract-side authorization mechanism. A SEP-10 verified session proves account ownership for web authentication; it does not authorize an invocation. Full transaction signing and Soroban authorization-entry signing are distinct client flows [R03, R04, R19].
- A contribution transfer and its GTpot accounting must occur in the same invocation; a direct token transfer to a contract address does not run the contract's contribution logic. In the approved permissionless-payout design, final funding is recorded separately, then payout executes in a separate transaction that atomically derives recipient and amount and updates payout state [R04, R07, R09, R14].
- Persistent storage can expire/archive and must be explicitly extended/restored. Storage reads/writes do not imply indefinite lifetime [R08].
- Simulation prepares/estimates a proposed transaction but is not a write. Submission acceptance does not equal success; poll transaction status. `NOT_FOUND` is not proof of failure while the transaction may still be included [R13, R15, R16].
- Soroban event history is bounded. An indexer may support long-term UX history, but contract state remains authoritative and indexer data must be reconciled [R12].
- Protocol resource limits and fee settings can change independently of protocol releases. Recheck live limits and benchmark worst-case 10-member contribution, payout, election and refund calls before implementation/deployment [R02, R20].
- Contract executable upgrades do not automatically migrate application state. An upgrade/admin policy is a product and security decision, not an implementation convenience [R24].
- Reproducible source/Wasm verification does not establish that the source is secure; independent review remains necessary [R23, R27].
- A SAC amount parameter is `i128`, but an account balance and transfer remain constrained by signed 64-bit stroops; the effective XLM payout ceiling is a Stellar technical limit, not a GTpot product maximum [R29].
- Contract deployment and child-instance guidance remains relevant only to external architecture choices. GTpot's approved MVP uses one shared contract instance, with Pot IDs and storage keys isolating logical Pots; no deployer/factory must create individual Pot contracts [R31, R32].
- The transaction source account signs and pays inclusion/resource fees; `getFeeStats` reports changing fee distributions. Fees are not fixed or platform-sponsored in the GTpot MVP [R30, R33].
