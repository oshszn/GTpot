# GTpot Soroban Contracts

The contract crate is an environment scaffold only. It contains a `ping` function and smoke test; no GTpot financial logic has been implemented or deployed.

Read [ARCHITECTURE.md](./ARCHITECTURE.md) for the canonical GTpot Soroban technical dossier. The approved MVP uses one shared immutable contract with pot-scoped storage, no individual Pot deployment, permissionless payout execution, Crockford `POT-XXXXXXXX` IDs, equal creator/curator authority, on-chain curator elections, pre-payout exits and failure/refunds, fresh and completed-pot burning, and permanent on-chain financial history. Proposed interfaces are design material, not implemented behavior.

Use [TESTNET.md](./TESTNET.md) for the gated local/Testnet preparation and deployment procedure, and [RESEARCH_REFERENCES.md](./RESEARCH_REFERENCES.md) for official technical sources checked on 2026-12-24.

The Soroban contract must remain the financial source of truth for Pot lifecycle, member order, invitations, contributions, payout eligibility/execution, curator votes, failure confirmation, refunds and recipient enforcement. Supabase may support profiles, sessions, invitation delivery and derived indexing only; it must not determine or mutate financial outcomes. Retain necessary public financial records permanently; apply personal-data retention separately to off-chain information.

The financial and authority decision phase is complete, but that does not make the entire dossier implementation-ready or authorize code changes. Do not begin financial contract implementation, submit Testnet transactions or deploy until the remaining technical prerequisites are resolved and the user explicitly approves the next phase.
