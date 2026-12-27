# GTpot Product & Technical Development Specification

**Document role:** Product behavior and engineering source for GTpot's MVP, wallet/session layer, data architecture, Soroban contract, integration, testing and hackathon submission.

**Last consolidated:** 22 December 2026  
**Companion skill:** `SKILL.md` in this folder  
**Project-wide context:** `../gtpot-project-master-brief/GTpot_Project_Master_Brief.md`

## How to use this document

This document preserves the original MVP proposal and explicitly reconciles it with later approved decisions. The original proposal is historical input, not an equally current specification. Apply the **Approved product rules** and **Conflict resolution register** first. Do not implement a superseded proposal just because it appears later in the preserved original text.

## Status and implementation truth

- Product rules below describe intended/approved behavior, not proof of implementation.
- The actual repository, tests, deployed contract and Testnet transactions determine implementation status.
- Mark every item as **APPROVED**, **RECOMMENDED**, **OPEN**, **NOT IN MVP**, **PENDING CONFIGURATION**, or **VERIFIED IMPLEMENTED** as appropriate.
- Never mark a feature **VERIFIED IMPLEMENTED** without inspecting the code and running relevant tests or observing the actual network result.

## Approved product rules

### Pot configuration and membership

- A user creates a Pot with a custom name and fixed contribution amount.
- MVP asset: **XLM only**. USDC and other assets are not supported in this MVP.
- Each pot has exactly a 3–10 configured member target, including the creator. The target is the exact required activation count.
- The creator is the first member and first payout recipient.
- Other members receive positions in the order they join.
- All configured members must join before the first round can begin.
- The creator or current curator starts the first round.
- Membership and payout order lock once the cycle is activated.
- A Pot ID is generated in the canonical `POT-XXXXXXXX` format using eight Crockford Base32 characters. IDs are unique within the canonical contract and never reused.

### Contributions and rounds

- Every member contributes the same fixed amount in every round.
- Contributions are manually submitted through the connected wallet.
- No recurring automatic collection, payment deadlines, or late-payment penalties.
- A creator may select an application-level display interval (every 3, 7, 14 or 21 days, or every calendar month). This metadata is anchored to the confirmed `start_round` transaction for the current round; it is display/reminder guidance only and does not affect contract eligibility, impose a deadline, or trigger a payment. Legacy Pots with no stored interval remain unset.
- A round cannot become payout-eligible until every required member's contribution for that active round is confirmed.
- A member continues contributing in later rounds even after receiving their own payout.

### Payouts

- Payout order is sequential: creator first, then members in joining order.
- The payout recipient is determined by the contract's stored order; the creator cannot select a different recipient.
- Payout is permissionless after all required contributions are recorded.
- The contract derives recipient and amount; the caller cannot supply either.
- After a successful payout, the creator or curator starts the next round if the cycle is not complete.
- The cycle completes after every member has received exactly one payout.

### MVP exclusions

- USDC or multi-asset support.
- Automatic contributions, contract-enforced recurring schedules, payment deadlines, or late penalties. The separately approved application-level display interval is metadata only.
- Automatic payout inside the contribution transaction.
- Late-payment penalties.
- Interest, yield or investment returns.
- Variable contribution amounts.
- Complex governance/voting.
- Native mobile app.
- Advanced notifications.
- Withdrawal, administrative recovery and post-payout failure/refund are excluded. Limited pre-payout failure/refund, approved ordinary-member exit, fresh-pot burn refunds and completed-pot burn are contract-defined.

### Network and wallet

- Development/submission network: **Stellar Testnet**.
- Testnet assets have no real monetary value. Do not imply Mainnet availability.
- Current user-facing wallet name: **Varial (formerly Freighter)**, subject to verification against the actual installed wallet provider and integration. Historical docs use Freighter.
- Never request, transmit, log or store secret keys or wallet recovery phrases.
- A wallet connection is not by itself proof of wallet ownership or a fully authenticated application session.

## Conflict resolution register: original proposal vs approved direction

| Topic | Original proposal (historical) | Current authoritative direction |
|---|---|---|
| Asset | XLM or USDC; preferably stablecoin too | XLM only for MVP; no USDC. |
| Member count | Maximum members; recommends 4–6 | MVP target is exactly 3–10 including creator; all configured members must join before activation. |
| Payout order | User-selectable or automatic sequential | Sequential joining order; creator first; no custom order selection in MVP. |
| Payout trigger | Creator or automatic if possible | Permissionless separate payout after full funding. |
| Contribution schedule | Original proposal leaves timing open | Current UX phase permits an optional off-chain display interval only; the contract does not enforce timing or deadlines and never submits automatic contributions. |
| Wallet label | Freighter | User-facing label Varial (formerly Freighter), with integration compatibility verified in code. |
| Frontend stack | Next.js or React + Tailwind; later suggested Next.js + TypeScript | These were suggestions, not a final locked stack. Preserve the actual existing repository stack unless the user authorizes a change. |
| Data architecture | Most state in contract; frontend reads contract | Contract remains source of truth for on-chain pot state. A modular backend/database may be used for auth/profile/session and indexing needs. Do not assume all data belongs in either frontend, contract or Supabase. |
| Supabase | Not mentioned | Do not integrate in current phase; handle in a later dedicated phase. |
| Smart contract timing | Proposed as core MVP component | Start after current frontend/backend phase and later Supabase integration, per current user sequence. |
| Contract topology | One main contract proposed historically | One shared immutable contract with isolated Pot-scoped records; no individual Pot contracts. |

## Current development sequence and phase boundaries

### Phase A — current: frontend and wallet/account/session backend, without Supabase

- Inspect the actual repository and current app before changing it.
- Finish the requested frontend and wallet experience using the existing project architecture.
- Implement connect/disconnect and wallet state accurately.
- Where a profile/session requires proof of wallet ownership, use a server-issued challenge and server-side signature verification (SEP-10-compatible authentication or the explicitly selected Stellar authentication protocol).
- Do not create a trusted profile/session merely because a wallet extension returned a public address.
- Returning verified wallets should resolve to the same profile.
- Logout ends the application session and restores the disconnected UI state.
- If persistence is needed before Supabase, use a lightweight modular temporary backend/database. Keep service interfaces replaceable and avoid tightly coupling UI components to the temporary storage implementation.
- Do not integrate Supabase in this phase.
- Do not write or deploy the Soroban contract in this phase.

### Phase B — Supabase integration

- Begin only after Phase A is complete and reviewed.
- Determine which data/services genuinely belong in Supabase (e.g. profile metadata, application sessions, auxiliary indexing/cache data if justified).
- Keep on-chain pot balances, membership, contribution confirmations, payout order and contract state authoritative on Stellar/Soroban; do not duplicate them as an independent mutable source of truth.
- Migrate or replace temporary persistence through clean service/repository boundaries.
- Define access policies, row-level security, secrets handling, environment configuration and migration strategy before production data is used.
- Do not claim Supabase integration is complete until verified in the app and tests.

### Phase C — Soroban contract

- Only after Phases A and B, design and implement the Rust/Soroban contract against the approved product rules.
- Specify storage model, authorization, asset transfer mechanics, round lifecycle, contribution replay protection, payout eligibility, recipient enforcement, cycle completion, error codes and event/indexing strategy before deployment.
- The contract must enforce critical rules; frontend-only checks are insufficient.
- Use XLM only for the MVP.
- Test edge cases and adversarial/unauthorized calls before deployment.

### Phase D — end-to-end Testnet integration and submission

- Integrate frontend, Supabase-supported application data and the deployed Soroban contract.
- Test create, join, activation, contribute, payout, next-round and completion.
- Verify transaction finality before updating UI to success.
- Produce verified contract addresses and transaction hashes only after real Testnet deployment/tests.
- Prepare a clear judge-ready README and public repository. Do not add GitHub to public website navigation/footer under the current website decision.

## Architecture boundaries and security requirements

- **Soroban contract:** authoritative enforcement and state for pot configuration, member positions, active round, contributions, payout eligibility, recipient sequence, payout execution and cycle completion.
- **Wallet:** signs user-authorized operations. Never collect secret keys or recovery phrases.
- **Frontend:** displays verified contract/application state and initiates wallet-authorized operations; never acts as the security boundary for payout rules.
- **Backend (temporary now; later Supabase or other approved service):** server-side challenge issuance/verification for wallet authentication, profile/session persistence and only those auxiliary services justified by the product. It must not be able to falsify on-chain state.
- **Indexer/cache (if needed):** derived and rebuildable; never authoritative over contract state. Its need is an architecture decision to verify, not an assumed requirement.
- **Secrets:** server secrets stay server-side; public frontend configuration must not expose credentials.
- **Idempotency/replay protection:** prevent duplicate joins, duplicate contributions, repeated payouts and duplicate state transitions at contract/backend boundaries as appropriate.
- **Transaction status:** distinguish wallet approval, submission, pending confirmation, confirmed success and failure. Do not display success before chain confirmation.

## Open decisions that must not be guessed

1. Exact live Protocol 30 SDK, CLI, host and JS SDK compatibility.
2. XLM and resource representation limits after live Testnet verification.
3. Persistent storage rent, TTL and restoration requirements.
4. Whether a derived indexer is required for durable UX history.
5. Exact supported Varial/Wallets Kit desktop and mobile signing environments.
6. Transaction explorer and URL format.
7. ABI, storage-key layout and exact contract event names.
13. Actual contract address, deployment state and test evidence.
14. Legal operator, jurisdiction and real data practices.
15. Exact backend persistence/authentication implementation in Phase A and migration plan to Phase B.

## Verification and acceptance checklist

### Wallet/account/session

- [ ] Wallet is detected correctly; missing, cancelled, rejected and failed connections are distinguished.
- [ ] No secret key or recovery phrase is requested or exposed.
- [ ] Ownership is verified by a signed challenge where an authenticated profile/session is created.
- [ ] Challenge is server-issued, single-use/expiring as appropriate, and signature is verified server-side.
- [ ] New verified wallet creates/retrieves the correct profile; returning wallet resolves to the same profile.
- [ ] Logout invalidates the app session and restores disconnected state.
- [ ] Wallet address display is shortened safely; full address remains copyable/inspectable where needed.
- [ ] Desktop and supported mobile connection paths are tested.

### Pot lifecycle

- [ ] Create Pot validates name, XLM amount and configured member count against actual supported rules.
- [ ] Pot ID is generated uniquely and invitation link resolves to the correct pot.
- [ ] Join requires review and explicit confirmation.
- [ ] Creator is first member and first payout recipient.
- [ ] Other members are ordered by join sequence.
- [ ] Activation is blocked until all configured members have joined.
- [ ] Membership and payout order lock at activation.
- [ ] First round can be started only by authorized creator.

### Contributions and payouts

- [ ] Every member contributes the fixed amount for each active round.
- [ ] Duplicate contribution is prevented.
- [ ] Payout is blocked until all required contributions are confirmed.
- [ ] Any permitted caller can execute payout after full funding.
- [ ] Contract enforces next recipient from sequential order; caller cannot override recipient.
- [ ] Payout amount and asset are correct.
- [ ] Round advances only after successful payout.
- [ ] Creator can start next round only when appropriate.
- [ ] Cycle completes after every member receives one payout.
- [ ] Unauthorized, duplicate, premature and malformed calls fail safely.

### UI, network and release

- [ ] UI states reflect actual contract and transaction data.
- [ ] Pending and failed transactions are not shown as successful.
- [ ] Insufficient XLM and network fees are handled accurately; never invent fee values.
- [ ] Wrong-network, offline, wallet rejection and RPC errors are tested.
- [ ] Desktop/tablet/mobile layouts and accessibility are tested.
- [ ] Demo data is clearly marked and never mixed with live data.
- [ ] Testnet warning is visible in transaction contexts.
- [ ] README explains what the project does, setup, local run, Testnet testing, contract addresses and transaction hashes.
- [ ] Contract addresses/hashes are published only after verification.
- [ ] Submission reflects only work permitted within the hackathon period.

## Original MVP proposal preserved below

The following is the full original **GTpot (Group Trust Pot)** MVP proposal supplied as Document 2. It is retained to preserve the original problem framing, one-line pitch, feature list, flows, architecture ideas, stack suggestions, submission requirements and future ideas. Its proposals are historical wherever the conflict register above identifies a later decision.

---

# GTpot (Group Trust Pot)

GTpot, short for Group Trust Pot, is the official name of the project.

The name reflects the project’s core idea: bringing groups of people together to save, contribute, and receive pooled funds in turns through a transparent, trust-oriented system powered by the Stellar blockchain.

- **GT** = Group Trust
- **pot** = The pooled contributions collected from participating members.

**Official Brand Name:** GTpot  
**Full Name:** Group Trust Pot

# One-Line Pitch

GTpot (Group Trust Pot) is a simple rotating savings circle built on Stellar, where a small group of people contribute a fixed amount each round and one member receives the full pot in turn — transparent, low-fee, and built for real communities.

# Problem Statement

Traditional rotating savings groups (commonly called ajo, susu, merry-go-round, or pot systems) are widely used in many communities. People contribute money regularly and take turns receiving the full amount.

These systems currently suffer from:

- Heavy reliance on personal trust.
- Manual tracking of who has paid.
- Risk of delays or disputes.
- No transparent public record.
- High friction when using banks or cash.

There is a clear need for a simple, transparent, low-cost on-chain version of this familiar system.

# Solution

GTpot brings the classic rotating savings model on-chain using Stellar.

A group creates a “Pot”. Members join and contribute a fixed amount each round. Once everyone has paid, the full pot is paid out to the next person in the rotation.

Everything is recorded transparently on Stellar with very low fees.

GTpot aims to combine the familiarity of traditional community savings systems with the transparency and reliability of blockchain technology.

# Target Users

- Friends and family groups.
- Community associations.
- Small cooperatives.
- Informal savings groups that already use ajo/susu systems.
- Anyone who wants a transparent and low-cost way to run rotating savings.

# Core MVP Features (Must Have)

## 1. Create a Pot

- Set contribution amount (in XLM or USDC).
- Set maximum number of members (recommended 4–6 for MVP).
- Set the order of payout (or automatic sequential order).
- Creator becomes the first admin.

## 2. Join a Pot

- Members connect Freighter wallet.
- Join by invitation or pot ID/link.

## 3. Contribute / Deposit

- Members deposit the fixed amount for the current round.
- Clear status showing who has paid and who has not.

## 4. Payout

- When all members have contributed, the full pot is sent to the next person in the rotation.
- Payout can be triggered by the creator or automatically if possible.

## 5. Dashboard

- Current round number.
- Pot balance.
- List of members and payment status.
- Who receives the next payout.
- History of previous payouts.

## 6. Basic Admin Controls

- Creator can start the next round after a payout.

# What is Intentionally Left Out of the MVP

- Late payment penalties.
- Interest or yield.
- Variable contribution amounts.
- Complex governance or voting.
- Multi-token support beyond XLM + one stablecoin.
- Mobile app.
- Advanced notifications.

Keep the scope very tight so it can be finished in a few days.

# Main User Flows

## Flow 1: Create a Pot

1. User connects Freighter wallet.
2. Clicks “Create Pot”.
3. Enters contribution amount, max members, and payout order.
4. Confirms and deploys/creates the pot.
5. Receives a shareable link or Pot ID.

## Flow 2: Join and Contribute

1. Member opens the pot link.
2. Connects wallet.
3. Joins the pot.
4. Deposits the required amount for the current round.
5. Sees updated payment status.

## Flow 3: Receive Payout

1. All members have paid.
2. Creator (or system) triggers payout.
3. Full pot is sent to the next member in line.
4. Round number increases.
5. New round begins.

# Technical Architecture (Simple Version)

## Frontend

- Next.js or React + Tailwind CSS.
- Freighter wallet integration.
- Clean and simple dashboard UI.

## Smart Contract (Soroban)

One main contract that manages:

- Pot configuration (amount, members, current round).
- Member list and payment status.
- Deposits.
- Payout logic.
- Round progression.

## Blockchain

- Stellar Testnet for development and submission.
- Support for native XLM and preferably USDC.

## Storage

- Most state lives in the Soroban contract.
- Frontend only displays data from the contract.

# Suggested Tech Stack

- **Frontend:** Next.js + TypeScript + Tailwind.
- **Wallet:** Freighter.
- **Stellar SDK:** Official JavaScript SDK.
- **Smart Contracts:** Soroban (Rust).
- **Tools:** Stellar CLI, Scaffold Stellar (recommended), Freighter.
- **Deployment:** Testnet + public GitHub repository.

# Submission Requirements Alignment

To meet Stellar Full Orbit rules, the final submission must include:

- Public GitHub repository.
- Clear README with:
  - What the project does.
  - How to run it.
  - Contract addresses / transaction hashes on testnet.
  - How to test the full flow.
- Working product that judges can actually run.
- Only work done during the hackathon period.

# Definition of Done (MVP)

The project is considered complete when:

- A user can create a pot.
- Other users can join and deposit.
- When everyone has paid, the pot can be paid out to the correct person.
- The dashboard correctly shows status and history.
- Everything works on Stellar Testnet.
- README is clear enough for a judge to test it without asking questions.

# Future Expansion Ideas (After MVP)

- Late payment penalties.
- Automatic recurring rounds.
- Support for more stablecoins.
- Group chat or notes.
- Mobile-friendly version.
- Reputation or completion badges.

# Recommended README Structure

1. Project name and short description.
2. Problem.
3. Solution.
4. How it works (simple explanation).
5. Features.
6. Tech stack.
7. How to run locally.
8. How to test on testnet.
9. Contract addresses.
10. Screenshots or short demo video (optional but helpful).
11. Future plans.

# Official Project Identity

**GTpot — Group Trust Pot**

*Save together. Receive in turns.*

Built on Stellar.
