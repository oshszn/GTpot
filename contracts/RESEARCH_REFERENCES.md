# Soroban and Stellar Research References

The following official sources establish the current setup and architecture practices used for GTpot.

- Stellar smart-contract setup: https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup
- Stellar Hello World and workspace structure: https://developers.stellar.org/docs/build/smart-contracts/getting-started/hello-world
- Stellar Rust contract dialect: https://developers.stellar.org/docs/learn/fundamentals/contract-development/rust-dialect
- Soroban authorization: https://developers.stellar.org/docs/learn/fundamentals/contract-development/authorization
- Soroban storage concepts: https://developers.stellar.org/docs/build/smart-contracts/example-contracts/storage
- Soroban auth testing: https://developers.stellar.org/docs/build/smart-contracts/example-contracts/auth
- Soroban SDK crate: https://docs.rs/soroban-sdk/latest/soroban_sdk/
- Stellar Asset Contract/native XLM search: https://developers.stellar.org/.well-known/search?q=Stellar%20Asset%20Contract%20XLM%20transfer
- Stellar CLI installation: https://developers.stellar.org/docs/tools/cli/install-cli
- Stellar CLI cookbook: https://developers.stellar.org/docs/tools/cli/cookbook
- Native XLM SAC: https://developers.stellar.org/docs/tokens/stellar-asset-contract
- Contract testing guide search: https://developers.stellar.org/.well-known/search?q=contract%20testing%20mock_all_auths

Key conclusions:

- Contracts must use Rust and the `wasm32v1-none` target.
- The Stellar CLI must build contracts and apply contract-size/release settings.
- Soroban SDK 30 is the current release family recorded by official setup guidance.
- Contract state should use persistent and instance storage carefully.
- Host-managed authorization uses `Address::require_auth`.
- Native XLM uses the Stellar Asset Contract with stroop-based `i128` amounts.
- Tests should use Soroban test environments and explicit authorization assertions rather than relying only on mocked authorization.
