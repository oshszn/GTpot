# GTpot Soroban Testnet Preparation

## Network

Use Stellar Testnet only for the current development phase.

Network passphrase:

`Test SDF Network ; September 2015`

Network configuration must use the official Stellar Testnet RPC/Horizon endpoints from the installed Stellar CLI or official environment configuration. Do not commit accounts, secrets or funded identity names.

## Build

Use the Stellar CLI for Soroban builds:

```powershell
stellar contract build
```

Do not use plain `cargo build` as the release build procedure. The contract crate must compile for `wasm32v1-none`, and the CLI applies the required release settings.

## Tests

Run local contract tests with Cargo:

```powershell
cd C:\Users\USER\Desktop\GTpot
cargo test
```

Contract tests should cover:

- Pot creation.
- Creator as first member.
- Join order.
- Duplicate joins.
- Member limit/capacity behavior once resolved.
- Activation by creator only.
- Activation before all members join.
- Membership lock after activation.
- Fixed contribution validation.
- Duplicate contributions.
- Insufficient contributions blocking payout.
- Creator-only payout.
- Contract-derived recipient.
- Recipient cursor progression.
- Next-round start only after payout.
- Cycle completion after final payout.
- Unauthorized, malformed and premature calls.

## Deployment commands

Deployment and invocation require a funded Testnet identity. Do not create or commit a secret identity.

Typical setup:

```powershell
stellar keys generate gtpot-testnet --network testnet
```

Fund and verify the identity through the official Testnet faucet/account flow manually when credentials/network access are available.

## Native XLM SAC

Retrieve the native XLM contract ID:

```powershell
stellar contract id asset --network testnet --asset native
```

No deployment is needed for the native XLM SAC itself.

## Deployment remains blocked

Do not deploy, install or invoke an unfinished financial contract. Deployment waits for:

- Member count semantics and limits.
- XLM precision and limits.
- Cancellation/refund behavior.
- Stalled/default handling.
- Pot ID format.
- Creator unavailable recovery.
- Upgrade/recovery approval.
