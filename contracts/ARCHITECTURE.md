# GTpot Soroban Contract Architecture

## Status

This document records approved requirements, technical recommendations and open product decisions. It does not declare any contract implementation complete.

## Recommended structure

Use one primary GTpot pot contract for the MVP rather than a separate registry contract unless later discovery requirements justify one.

The contract should keep:

- A Pot ID to contract-instance or registry lookup mapping.
- Creator address.
- Fixed contribution amount in stroops.
- Configured member count.
- Members in join order.
- Creator at payout position zero.
- Pot status: awaiting members, ready, active round, payout ready, completed.
- Active round number.
- Current-round paid member set.
- Next payout recipient index.
- Payout count and final-cycle state.
- Native XLM Stellar Asset Contract address.

## Pot lifecycle

1. Creator creates a pot.
2. Contract records creator as member position zero.
3. Other members join before activation.
4. Creator starts the first round only after all configured members have joined.
5. Activation locks membership and payout order.
6. Members make a fixed XLM contribution for the active round.
7. The contract records contributions only after successful authorized transfer.
8. When every required contribution is confirmed, the creator may trigger payout.
9. The contract derives the recipient from its sequential payout cursor.
10. After successful payout, the creator starts the next round.
11. The cycle completes after each member has received exactly one payout.

## XLM handling

Use the native XLM Stellar Asset Contract as an SEP-41 token interface. Amounts are in stroops with seven asset decimals. Native XLM's SAC contract address is available through `stellar contract id asset --network testnet --asset native`.

Contributions and payouts must use `i128` stroops and checked arithmetic. The contract must verify positive amounts and avoid underflow/overflow.

## Authorization

Use `Address::require_auth` for creator and member operations.

- Creator-only: start first round, trigger payout, start next round.
- Member-only: join and contribute.
- Contract-derived recipient: payout recipient cannot be supplied or overridden by the creator.

## Storage

Use persistent storage for pot configuration and lifecycle state. Use instance storage only for a small global or per-instance configuration. Use temporary storage only for short-lived data that is not authoritative. Apply TTL extension to persisted records used in active lifecycle state.

## Events

Emit events for:

- Pot creation.
- Member join.
- Round activation.
- Contribution confirmation.
- Payout completion.
- Round advancement.
- Cycle completion.

Events are derived audit signals. Contract state is authoritative.

## Supabase boundary

Supabase may store wallet profiles, sessions and auxiliary discovery/indexing data. Supabase must never determine or mutate pot balance, round state, payout eligibility, recipient or financial outcomes. The frontend and backend must verify contract state before showing success.
