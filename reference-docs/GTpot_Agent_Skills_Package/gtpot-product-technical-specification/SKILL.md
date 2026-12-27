---
name: gtpot-product-technical-specification
description: Use for GTpot product rules, wallet authentication, backend and Supabase sequencing, Soroban contract design, Stellar integration, security, testing, and hackathon technical delivery. Read the full technical specification before implementation.
---

# GTpot Product & Technical Development Skill

## Required source

Before product or engineering work, read `GTpot_Product_Technical_Development_Specification.md` in this folder and the project-wide `GTpot_Project_Master_Brief.md` in the companion skill folder. The technical specification contains approved product rules, the conflict register, phase boundaries, open decisions, acceptance tests and the preserved original MVP proposal.

## Non-negotiable product rules

1. MVP asset is **XLM only** on **Stellar Testnet**. No USDC or other asset support in the MVP.
2. Creator is first member and first payout recipient. Remaining members follow joining order.
3. Contributions are fixed, equal and manually submitted each round.
4. All 3–10 configured members must join before either creator or curator starts the first round.
5. Membership and payout order lock after activation.
6. Payout eligibility requires all required contributions for the active round to be confirmed.
7. Payout is permissionless after the round is fully funded. The contract determines the recipient and amount.
8. Creator or curator starts the next round after successful payout. Cycle completes after every member receives one payout.
9. No automatic contributions, automatic payouts inside the contribution transaction, late penalties, yield, variable contributions, governance, USDC or native mobile app in the MVP.
10. Do not invent cancellation, refunds, withdrawals, default recovery or deployment details. Member limits, amount limits and the `POT-XXXXXXXX` Crockford Base32 Pot ID format are approved as documented.

## Phase guardrails

- **Current phase:** preserve the verified frontend, wallet/account/session backend and Supabase profile/session integration.
- Use a lightweight modular temporary backend/database only if required; keep it replaceable.
- Wallet connection is not ownership verification. For authenticated profiles/sessions, use a server-issued signed challenge and server-side signature verification (SEP-10-compatible or the explicitly approved equivalent).
- Never request or store wallet secret keys or recovery phrases.
- **Supabase integration status:** profile/session persistence is implemented and verified; keep on-chain pot state outside Supabase.
- **Next approved implementation boundary:** do not design/build the Soroban financial contract until unresolved product decisions are resolved and the user explicitly approves implementation.
- Then integrate and test the complete lifecycle on Stellar Testnet.

## Engineering rules

1. Inspect the existing repository and current architecture before editing. Preserve working code; no rebuild without explicit authorization.
2. Do not add unapproved Supabase or Soroban work. Preserve the completed Supabase profile/session integration and do not begin financial contract implementation without explicit approval.
3. Keep frontend, auth/session, persistence, wallet and contract interfaces separated so future integration is maintainable.
4. Critical product rules must be enforced by the contract, not only the UI.
5. Prevent duplicate/replayed joins, contributions, payouts and state transitions.
6. Treat indexers/caches as derived data, never authoritative.
7. Keep secrets server-side and avoid logging sensitive authentication material.
8. Distinguish wallet approval, transaction submission, pending confirmation, confirmed success and failure.
9. Never show a transaction as successful before network confirmation.
10. Use actual repository conventions and verified SDK/API versions; do not assume a suggested stack is locked.
11. Do not invent contract addresses, transaction hashes, RPC endpoints, explorer links or environment values.
12. Write tests for positive, negative, unauthorized, duplicate and edge-case flows.

## Required completion report

At the end of each task, state:
- Files/components changed.
- Behavior implemented.
- Tests actually run and their results.
- What remains unimplemented or unverified.
- Any open decisions blocking the next phase.

Never report a successful build, test, wallet connection, contract deployment or transaction unless it was actually observed.
