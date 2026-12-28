# GTpot — Group Trust Pot

**Group savings, made simple.**

GTpot is a rotating group-savings application built on Stellar. It uses a shared Soroban smart contract to coordinate XLM contributions, member positions, round funding, and sequential payouts across groups of 3–10 members.

The application is currently deployed on **Stellar Testnet**. Testnet XLM has no real monetary value.

## Why GTpot

Traditional rotating savings groups often rely on spreadsheets, personal messages, and the judgment or memory of a group administrator. Members need to know who joined, who contributed, who receives the next payout, and whether a round is fully funded.

GTpot makes those rules visible and verifiable. A Pot has a fixed contribution amount, an ordered member list, and an explicit contribution round. Membership and payout order are locked when the cycle starts. When every active member has contributed, a separate payout transaction becomes eligible.

GTpot does not promise guaranteed participation, guaranteed payouts, investment returns, or real-world financial completion. It provides transparent coordination for a familiar group-savings process.

## How it works

1. **Create a Pot**
   - A creator chooses a Pot name, fixed native XLM contribution, and a member target from 3 to 10.
   - The creator becomes the first member and first payout recipient.

2. **Invite and join**
   - The creator or curator invites specific Stellar wallet addresses.
   - The invited wallet authenticates with the application and reviews the joining requirements.
   - Joining is invitation-bound and submitted as an explicit wallet-authorized transaction.

3. **Start a round**
   - Once all configured members have joined, the creator or curator starts the first round.
   - Joining closes and membership/payout order becomes locked.

4. **Submit contributions**
   - Each active member submits the fixed XLM amount manually during the round.
   - The contract records the contribution and rejects duplicate or incorrect contribution attempts.

5. **Become payout-ready**
   - A round becomes eligible for payout only after every active member's contribution is confirmed.
   - No caller supplies a recipient or payout amount.

6. **Execute payout**
   - Any permitted caller can submit the separate `execute_payout` transaction.
   - The contract derives the recipient and gross payout from the active member count and fixed contribution.
   - The payout is not automatic inside the final contribution transaction.

7. **Continue or complete**
   - The creator or curator starts the next round after a successful payout.
   - The payout cursor advances in joining order.
   - The Pot becomes Completed after every active member receives one payout.

## Roles

- **Creator**
  - Creates the Pot.
  - Is the first member and first payout recipient.
  - Can invite or revoke invitations before activation.
  - Can start rounds after a successful payout.

- **Curator**
  - Starts as the creator.
  - Can be replaced through an on-chain member election.
  - Shares the creator's operating authority for eligible round and management actions.
  - Cannot choose the payout recipient or payout amount.

- **Member**
  - Joins an addressed invitation.
  - Contributes during active rounds.
  - May participate in a curator election.
  - Can use the eligible exit, failure-review, refund, or burn workflows defined by the contract.

## Key features

- Fixed native XLM contributions.
- 3–10 member Pots.
- Address-bound invitations.
- Wallet-authenticated sessions.
- Manual contribution rounds.
- Contract-derived payout recipient and amount.
- Permissionless payout execution after full funding.
- Sequential creator-first payout order.
- Creator and curator round-management roles.
- Curator election, member exit, failure review/refund, and Pot burn safeguards.
- Application transaction history and status reconciliation.
- Public, structured AI-readable product documentation.

## Architecture

GTpot separates contract authority from application data:

- **Soroban contract**
  - Authoritative for Pot configuration, membership, lifecycle, contributions, payout eligibility, recipient order, held funds, and liabilities.
  - Implemented in Rust as one shared contract instance with Pot-scoped records.

- **Native XLM SAC**
  - Receives contribution transfers and sends approved payout and refund transfers.
  - Direct transfers do not become Pot contributions.

- **JavaScript frontend**
  - Presents verified contract state and application metadata.
  - Prepares operations and requests explicit user wallet approval.

- **Node.js backend**
  - Issues and verifies wallet authentication challenges.
  - Builds and prepares Soroban transactions.
  - Accepts wallet-signed XDR submissions.
  - Preserves transaction hashes and reconciles final network status.
  - Never receives or stores wallet secret keys or recovery phrases.

- **Supabase**
  - Supports profiles, application sessions, Pot display metadata, transaction records, and derived application data.
  - Supabase metadata is not proof of an on-chain Pot operation.

- **Indexer and notifications**
  - Contract/network events are derived convenience data.
  - Indexed events are not authoritative for Pot balances or transaction success.
  - The production persistent indexer worker is not currently kept continuously running.

## Technology

- Stellar Testnet
- Soroban
- Rust
- Native XLM Stellar Asset Contract
- JavaScript
- Node.js
- Stellar JavaScript SDK
- Stellar Wallets Kit / Varial-compatible wallet integration
- SEP-10-style server-verified wallet authentication
- Supabase
- Vercel
- Playwright and Node test runner

## Verified Stellar Testnet deployment

| Item | Value |
|---|---|
| Network | Stellar Testnet |
| Contract | [`CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH`](https://stellar.expert/explorer/testnet/contract/CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH) |
| Native XLM SAC | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| Initialization transaction | [`9c0aa55cee4ff5b5b73fe0540923cfa93830275c6ef99d8c8caddf1432b65f5a`](https://stellar.expert/explorer/testnet/tx/9c0aa55cee4ff5b5b73fe0540923cfa93830275c6ef99d8c8caddf1432b65f5a) |

The initialization transaction is verified separately from contract deployment. The repository and available evidence do not provide a deployment transaction hash, so one is not claimed here.

## Verified lifecycle evidence

The Phase 4 Testnet lifecycle created and completed Pot `POT-18B4F972`:

- Four members.
- Sixteen 1-XLM contributions across four rounds.
- Four successful payouts.
- Thirty-seven browser-submitted lifecycle operations.
- Direct Stellar RPC verification for all thirty-seven transaction hashes.
- Final lifecycle state: `Completed`.
- Final contract-held XLM balance: `0`.

Representative references:

- [Phase 4 Pot creation](https://stellar.expert/explorer/testnet/tx/1ffcd0e6e45e8e6ec01aaee023b094e6d0457e2781cc04ca0cae3fbe3ce2543c)
- [First Phase 4 payout](https://stellar.expert/explorer/testnet/tx/0e4b69f6f1ba7c3d637ba8cd432e694cd3ae3703ef40c6bde380ecb0c4b59d13)
- [Final Phase 4 payout](https://stellar.expert/explorer/testnet/tx/64192bc63d7f5db8e452276e70eb76c442ee101dc5d9d499d0d1687545b69ef5)

Another verified Pot, `POT-4D28E9B9`, completed a four-member, four-round lifecycle. Its first round included four 1-XLM contributions and a 4-XLM payout at ledger `6439917`.

## AI-readable documentation

GTpot publishes a public Markdown product and technical reference at:

**https://grouptrustpot.xyz/pot.md**

The document gives developers and AI-assisted tools a structured view of:

- the GTpot product model;
- lifecycle and role rules;
- invitation and joining behavior;
- fixed contributions;
- payout mechanics;
- transaction status;
- architecture boundaries;
- supported and unsupported behavior.

It is informational only. It does not authorize an agent or integration to access a wallet or execute a financial transaction.

## Run locally

Requirements:

- Node.js 20 or newer
- Rust and Cargo for contract tests

Install and start:

```powershell
git clone https://github.com/oshszn/GTpot.git
cd GTpot
npm.cmd ci
npm.cmd start
```

The local server listens on `http://127.0.0.1:4173` by default.

For a local Testnet-backed application, configure:

- `GTPOT_STELLAR_NETWORK=testnet`
- `GTPOT_TESTNET_RPC_URL`
- `GTPOT_CONTRACT_ID`
- `GTPOT_NATIVE_XLM_SAC` optionally; if omitted, the canonical Testnet SAC is used

Supabase and production-only variables may be configured for persistent application data and production sessions. Keep signing keys and secret keys in the server environment or local secret configuration. Do not commit secrets.

## Testing

JavaScript tests:

```powershell
npm.cmd test
```

Frontend and Vercel build:

```powershell
npm.cmd run vercel-build
```

Rust contract tests:

```powershell
cargo test --manifest-path contracts\gtpot\Cargo.toml
```

Diff whitespace check:

```powershell
git diff --check
```

The Vercel build command checks and bundles the existing frontend; it does not compile or verify the Rust/Soroban contract.

## Current status and limitations

- GTpot is currently implemented and exercised on Stellar Testnet.
- Wallet-authenticated sessions and application transaction tracking are implemented.
- The deployed contract and its public interface have been verified.
- Some exceptional workflows are implemented and contract-tested but have not been completed through a full live-wallet acceptance journey.
- The production background indexer is not continuously operational; checkpoint and event freshness may lag.
- External notification delivery has not been verified with a live provider.
- No real-money Mainnet deployment is claimed.
- The project is not presented as a production-ready real-money financial service.

## Project links

- Website: https://grouptrustpot.xyz
- Public GitHub: https://github.com/oshszn/GTpot
- AI-readable documentation: https://grouptrustpot.xyz/pot.md
- Contract explorer: https://stellar.expert/explorer/testnet/contract/CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH

**GTpot — Pot in. Pay out.**
