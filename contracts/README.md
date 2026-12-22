# GTpot Soroban Contracts

This workspace is prepared for the GTpot Soroban contract implementation.

No financial contract logic has been implemented yet. This directory intentionally contains an empty contract crate so that toolchain, workspace, build and test setup can be verified independently.

The contract must remain the authoritative source for:

- Pot configuration and lifecycle.
- Member positions and join order.
- Fixed XLM contributions.
- Active round state.
- Payout eligibility.
- Sequential payout recipient enforcement.
- Creator authorization.
- Cycle completion.

Supabase must remain auxiliary profile/session and optional application indexing data. It must not be authoritative for balances, payout eligibility or contract lifecycle state.
