# GTpot Soroban Smart Contract Technical Dossier

## Status

This is the canonical technical dossier for the approved GTpot MVP contract.

**No smart contract is implemented or deployed.** The current Rust crate contains only the `ping` environment scaffold and smoke test. This document does not authorize implementation, Testnet deployment or wallet transactions.

The decisions in this file are reconciled to the latest approved product decisions. Technical proposals remain proposals until implementation verification.

## Product and authority decisions

- Stellar Testnet; native XLM only.
- 3–10 total members, including the creator.
- The configured member target must be reached before activation.
- Fixed contribution amount, at least 1 XLM, with no application-imposed maximum.
- Creator is member 0 and first payout recipient.
- Remaining recipients follow joining order.
- Joining is invitation-only.
- Creator and curator have equal operational authority.
- Payout is separate and permissionless after funding.
- A pot cannot fail or be refunded after the first successful payout.
- Creator and curator cannot leave before the first successful payout.
- Member exit and burn settlement do not confiscate or abandon funds.
- Necessary on-chain financial records remain indefinitely.
- No contract upgrades, sponsorship or administrative financial recovery.
- Contract-wallet support is excluded.

## Contract architecture

Use one deployed shared Soroban contract. Each pot is a separate logical record inside the contract. Do not deploy a Pot contract instance for each pot.

```mermaid
flowchart LR
  UI[GTpot website] -->|read or submit pot-scoped invocation| C[One shared GTpot contract]
  W[Wallet] -->|signs and pays fees| C
  C -->|native XLM transfer| SAC[Native XLM SAC]
  C -->|pot-scoped events and state| RPC[Soroban RPC]
  RPC --> IDX[Optional derived indexer]
  IDX --> SUP[(Supabase metadata only)]
```

### Shared instance isolation

The shared contract stores every logical pot under a domain-separated key namespace. A method must require a valid `PotId` argument and must never infer or scan another pot.

Recommended storage layout:

```rust
enum ContractKey {
    Schema,
    NativeXlmSac,
    NextPotSequence,
    UsedPotIds,
}

enum PotKey {
    Config(PotId),
    Lifecycle(PotId),
    Members(PotId),
    Member(PotId, Address),
    Invitation(PotId, Address),
    Round(PotId, u32),
    Contribution(PotId, u32, Address),
    Payout(PotId, u32),
    PayoutCursor(PotId),
    Election(PotId, u32),
    ElectionVote(PotId, u32, Address),
    FailureReview(PotId, u32),
    FailureConfirmation(PotId, u32, Address),
    RefundEntitlement(PotId, Address),
    RefundClaim(PotId, Address),
    ExitRequest(PotId, Address),
    LegalAcceptance(PotId, Address),
}
```

Names are illustrative and must be finalised during implementation. Keys must include the Pot ID for every pot-specific record. A member address alone is never sufficient to locate financial state.

### Configuration and balance model

Each pot has an independent:

- Pot ID and immutable configuration.
- Creator and current curator.
- Member list and joining positions.
- `configured_target`, `active_member_count` and `next_join_position`.
- Fixed contribution in stroops.
- Recorded contribution total.
- Recorded payout total.
- Recorded refunded total.
- Remaining refundable contribution liability.
- Active round and round funding state.
- Payout cursor.
- Lifecycle status.
- Lifecycle and state revision counters.
- Recorded refund liabilities, separated by:
  - `failure_refund_liability`;
  - `exit_refund_liability`;
  - `burn_refund_liability`.
- Recorded successful refund total.

The separately tracked balances are:

```text
held =
  successful contributions recorded for this pot
  - successful payouts made for this pot
  - successful refunds paid for this pot

payout_liability =
  exact amount owed to the scheduled recipient after full funding
  +0 when not fully funded

refund_liability =
  unclaimed approved exit refunds
  + unclaimed approved burn refunds
  + unclaimed approved failure refunds

outstanding_liability =
  payout_liability + refund_liability

reserved_or_encumbered =
  outstanding_liability

unencumbered_held =
  held - outstanding_liability
```

These values are logical Pot-scoped accounting values, not separate SAC
subaccounts. `held` includes every successful contribution whether the round
is partially funded or fully funded. A partial round has no payout liability
until all current required members are funded, but its held funds are protected
and must not be used for payouts, refunds or transfers belonging to another
Pot.

When a round is fully funded and awaiting payout:

```text
payout_ready_amount = active_member_count * fixed_contribution_stroops
payout_liability = payout_ready_amount
```

Before full funding:

```text
payout_ready_amount = 0
payout_liability = 0
```

This derived approach is preferred: `payout_ready_amount` is never an
independent caller-controlled field. It is recalculated from confirmed
contribution records, current eligible membership and fixed contribution.
The current round stores a deterministic funding-ready state so payout can
verify it, but the amount itself is always contract-derived.

`reserved_or_encumbered` equals all current Pot obligations.
`unencumbered_held` is not an instruction to release or spend partial-round
funds. It is only a calculation used for protection and consistency checks.
Held funds in an incomplete Pot remain unavailable for unrelated transfer or
expenditure.

The shared contract has one actual native XLM SAC balance. Direct unsolicited
SAC transfers do not create or increase a Pot's held funds. Before any transfer,
the contract must:

1. Confirm the operation belongs to the correct Pot.
2. Confirm the Pot’s SAC balance/headroom is sufficient.
3. Confirm the shared contract’s actual SAC balance is sufficient for all contract obligations.
4. Update the Pot obligation and the transfer atomically.
5. Refuse cross-Pot transfer or reduction.

### Aggregate accounting invariant

For every operation, the contract must enforce:

```text
for every pot:
  pot.held >= pot.outstanding_liability

sum(all pot.held) <= actual_contract_sac_balance

sum(all pot.held) + unallocated_direct_sac_surplus
  = actual_contract_sac_balance

sum(all pot.outstanding_liability)
  <= sum(all pot.held)
  <= actual_contract_sac_balance
```

`outstanding_liability` includes only contract obligations:

- a funded round that is eligible for payout;
- recorded but unclaimed failure refunds;
- an approved exit refund that has not transferred;
- an approved burn refund that has not transferred.

Unsolicited direct XLM is neither a Pot contribution nor a Pot liability. It is
`unallocated_direct_sac_surplus` and cannot reduce or satisfy another Pot's
liability.

The invariants are checked with checked arithmetic after every successful
contribution, payout, exit refund, burn refund or failure refund.

A payout may debit only the selected Pot's `pot_held` and only the selected
Pot's current `payout_ready_amount`. A refund may debit only the selected Pot's
`pot_held` and its matching refund entitlement. The contract never searches
another Pot for funds or accepts a caller-supplied Pot balance.

This accounting remains safe after partial refunds because each successful
claim:

1. decreases that Pot's liability by the exact claim;
2. decreases that Pot's held amount by the exact transfer;
3. records the claimant and amount permanently;
4. prevents a second claim.

After an exit, `pot_held` is reduced only by the exit refund and the
departing member's membership/payout obligation is recalculated.

After a burn:

- completed-cycle burn moves no XLM and leaves historical held/payout records;
- fresh-burn refunds reduce `pot_held` and liability one claim at a time;
- unsolicited surplus is left unallocated.

After completed payouts, `pot_held` is not an independent approximation:
it is the derived XLM balance from recorded contributions minus successful
payouts and refunds. Historical payout records prevent later recalculation
from altering completed financial outcomes.

Direct XLM surplus remains unallocated and cannot be recovered through normal Pot operations.

No operation may calculate a transfer using only another Pot’s balance or aggregate contract balance.

## Pot IDs

The canonical format is:

```text
POT-XXXXXXXX
```

The eight characters use uppercase Crockford Base32:

```text
0123456789ABCDEFGHJKMNPQRSTVWXYZ
```

The ID has 40 bits of generated randomness and is 12 characters including the prefix and hyphen.

- Generate IDs with a cryptographically secure application random source.
- Normalize ASCII input to uppercase.
- Reject lowercase ambiguity; do not silently translate `I`, `L`, `O` or `U` because they are not valid symbols.
- Validate exact fixed length, prefix and character alphabet.
- Check the canonical used-ID map atomically.
- Never overwrite or reuse an ID, including after burn, refund or completion.
- Internal state uses the canonical string plus Pot ID keys.
- The Pot ID is not a secret or authorization credential.

The canonical contract owns uniqueness. Collisions are retried in the application, but only the contract’s atomic registration authorizes creation.

## Shared-contract interface

This section is a proposed interface, not an implemented ABI.

### Pot creation

`create_pot(creator, pot_name?, configured_target, contribution_stroops) -> PotId`

- `creator.require_auth()`.
- Validate target 3–10 inclusive.
- Validate contribution at least 10,000,000 stroops.
- Check configured payout amount and the contract/account transfer representation.
- Generate and reserve `POT-XXXXXXXX`.
- Persist a creator member at position 0.
- Initialize curator to creator.
- Set lifecycle `AwaitingInvitations`.
- Set `active_member_count = 1`.
- Set `failed_payout_count = 0`.
- No funds move.

Custom Pot names are presentation metadata and should not determine financial authority. Essential Pot identity is on-chain.

### Read operations

Suggested public reads:

- `get_pot(pot_id)`
- `get_member(pot_id, member)`
- `get_members(pot_id)`
- `get_invitation(pot_id, invitee)`
- `get_round(pot_id, round)`
- `get_contribution(pot_id, round, member)`
- `get_payout(pot_id, payout_index)`
- `get_payout_cursor(pot_id)`
- `get_election(pot_id, election_id)`
- `get_failure_review(pot_id, review_id)`
- `get_refund_entitlement(pot_id, member)`
- `get_exit_request(pot_id, member)`
- `get_legal_acceptance(pot_id, member)`
- `get_contract_info()`

Reads must validate the Pot ID and return explicit not-found states. Missing or malformed Pot IDs must fail, not return success-shaped empty Pot data.

### Invitations

`invite_member(pot_id, actor, invitee) -> void`

- Actor must be creator or current curator.
- Pot must be awaiting activation and not in financial settlement.
- Invitee must be a G-account.
- Invitee must not already be a member.
- A consumed or revoked invitation cannot be reused.
- Reject invitation if active member count plus pending unique seats would exceed configured target.
- Creator and curator may revoke and replace invitations only before activation.

Unused invitations do not expire automatically.

`revoke_invitation(pot_id, actor, invitee) -> void`

- Actor must be creator or curator.
- Invitation must be unused.
- The revoked invite cannot later join.

`join_pot(pot_id, invitee) -> member_position`

- `invitee.require_auth()`.
- Require affirmative acceptance of the applicable Terms and Policy.
- Require presentation and acknowledgement of the applicable Risk Disclosure.
- Present the applicable Privacy notice and record its version.
- Require a matching unused address-bound invitation.
- Reject duplicate membership.
- Reject joining after activation.
- Reject join if target is already reached.
- Append the next position and consume the invitation.
- Joining order is successful ledger execution order.

### Activation

`start_round(pot_id, actor) -> round`

The first call is activation. Either creator or curator may call it.

Before activation:

- Require `active_member_count == configured_target`.
- Require no active exit or failure review.
- Lock membership and payout order.
- Set round 1 active and contributions open.

After a successful payout, either creator or curator may start the next round.

Round state is separate from Pot lifecycle state:

```text
AwaitingMembers
ReadyForActivation
Collecting
PayoutReady
Pending
BetweenRounds
Completed
Failed
Burned
```

`PayoutReady` is derived from confirmed Pot-scoped contribution records and current
eligible membership. It is not a permissionless role trigger. The round becomes
funded only after every current member has recorded the fixed contribution.

Payout-ready amount recalculation:

```text
if round.status == Collecting:
  payout_ready_amount = 0
if round.status == PayoutReady:
  payout_ready_amount =
    count(current members) * fixed_contribution_stroops
else:
  payout_ready_amount = 0

payout_liability = payout_ready_amount
```

After a successful contribution, recompute funding and set `PayoutReady` only
when the derived payout amount is available and all current-member obligations
are funded. After a successful payout, set `payout_ready_amount` and
`payout_liability` to zero and update held funds atomically. After an ordinary
member exit or fresh-pot burn, recompute or retire the active round amount:

- Ordinary exit: remaining-member count determines a newly derived payout
  amount for the recalculated active round.
- Fresh burn: set round payout-ready and payout liability to zero; establish
  refund liabilities instead.
- Failure settlement: no payout liability remains.
- Subsequent round start: recompute from zero funded members and the fixed
  contribution for the remaining Pot roster.

## Contributions

`contribute(pot_id, member) -> RoundView`

- `member.require_auth()`.
- Validate Pot ID.
- Reject unless lifecycle is active and round is `Collecting`.
- Reject if member is not current.
- Reject duplicate `(pot_id, round, member)`.
- Invoke native XLM SAC `transfer(member, contract_address, fixed_amount)`.
- Record contribution only after transfer success.
- Increment round count and Pot recorded contribution total.
- Increment recorded Pot-held amount.
- Mark round `PayoutReady` only if every current member has recorded a contribution.

All contribution entries are immutable once confirmed. Replay protection is the unique `(pot_id, round, member)` key.

Direct SAC transfers to the contract do not invoke `contribute` and do not create records.

## Permissionless payouts

`execute_payout(pot_id, caller) -> PayoutView`

- Caller supplies no recipient or amount.
- Caller must authorize its own transaction but has no special payout role.
- Caller pays its own fee.
- Validate:
  - Pot exists.
  - Pot is in active rotation.
  - Active round is `PayoutReady`.
  - Every current member has a current-round contribution.
  - No payout exists for that `(pot_id, round, payout_index)`.
  - Payout cursor identifies the correct joined member.
  - Fixed payout amount equals current member count × fixed contribution.
- Validate checked arithmetic and current recipient/headroom.
- Invoke native XLM SAC transfer to the derived recipient.
- Commit in the same Soroban invocation:
  - payout record;
  - payout cursor increment;
  - round completion;
  - round state/next state;
  - Pot held and payout totals;
  - success event.

If any validation or SAC transfer fails, the invocation rolls back the payout record, cursor, balances and accounting. The round remains in `PayoutReady`. A failed or unknown transaction is not a successful payout.

Concurrent payout calls are serialized by ledger state. The first confirmed transaction advances the cursor; later transactions fail `PayoutAlreadyCompleted`.

After a successful payout:

- The Pot is either `BetweenRounds` or `Completed`.
- A member with a payout can only contribute in later rounds.
- Next round is explicit and may be started by creator or curator.
- No post-payout failure or full refund is permitted.

## Member exit

An ordinary member may request exit:

- after every member has received one payout; or
- before any member has received a successful payout.

The requester must authorize the request. Creator and curator may not leave before the first successful payout.

`request_exit(pot_id, member) -> ExitRequest`

- Verify current membership.
- Verify no active failure review.
- Verify approved lifecycle timing.
- Store one unresolved request.

`approve_exit(pot_id, actor, member) -> ExitResult`

- Actor is creator or current curator.
- Existing request must be approved.
- Creator and curator cannot use this action to leave pre-payout.

### Pre-payout exit settlement

For an ordinary member leaving before the first successful payout:

1. Calculate `refund_amount = sum(successful contribution records for that member in this Pot)`.
2. Require the remaining active member count to be at least 3.
3. Require the member's actual recorded entitlement and the Pot's actual held amount/liability to be sufficient.
4. Transfer the exact entitlement and atomically update membership, target, round funding and financial records.

The selected execution rule is:

- The approved exit is settled atomically. The exit and refund succeed only as one transaction.
- The departing member is removed from `active_members` and `payout_sequence`.
- The member's historical joining position and contribution/payout records remain visible.
- The remaining members retain their original joining positions and relative order.
- No payout entitlement is transferred to another member.
- `active_member_count` and `configured_target` both decrease by one.
- The original fixed contribution amount does not change.
- No replacement member is invited for the newly reduced target.

If no round is active or no round is collecting contributions:

- The Pot returns to `ReadyForActivation` when it has reached the reduced target.
- Because all remaining configured members are present and the first payout has not occurred, creator or curator may start the next round normally.
- No existing round contributes need to be recreated.

If a round is active and collecting:

- Existing successful contributions by remaining members remain valid for that active round.
- The departing member's successful contribution is not retained as remaining-member funding and is refunded.
- The contract removes the departing member from the recalculated funding set.
- Remaining members who have not contributed for that round must still contribute once.
- Remaining members who already contributed do not contribute again.
- The round remains `Collecting`; it becomes `PayoutReady` as soon as every remaining current member has a successful contribution.
- Payout amount is recalculated to `remaining_member_count × fixed_stroops`.
- Payout order remains the original relative joining order of remaining members.
- The round number does not restart merely because membership shrank.

If a round is already `PayoutReady`:

- Existing contributions by remaining members remain valid.
- After removing the departing member and refunding their contribution, the round is recalculated over remaining members.
- If every remaining member is funded, the round remains `PayoutReady`.
- If it is no longer consistent, the Pot is returned to `Collecting` and only missing remaining members contribute.

If a round is `BetweenRounds`:

- Membership and target shrink without any contribution or refund except the exit refund.
- The next round uses the remaining roster and recalculated payout amount.

The transfer and all membership/round/target/accounting updates are one atomic
transaction. If the SAC transfer or any invariant check fails, neither exit nor
refund is committed.

No exit can:

- remove creator or curator pre-payout;
- reduce the group below 3;
- change another member’s contribution amount;
- compact or alter existing joining positions;
- transfer a payout entitlement;
- create a refund greater than recorded contributions.

Creator or curator departure after full cycle completion may be recorded as non-current without changing payout history.

## Burning

`burn_pot(pot_id, actor) -> BurnResult`

Creator and curator have equal authority and must both satisfy the same eligibility checks.

A fresh Pot is eligible for burn if:

- Lifecycle is before the first successful payout.
- No payout has succeeded.
- It is pre-activation or in an active `Collecting` round.
- It has no active failure review or conflicting payout.

The safest MVP rule is:

- `AwaitingMembers` or `ReadyForActivation` may be burned.
- An active `Collecting` round may be burned before a successful payout.
- Burning an active round freezes it and blocks further contributions,
  membership changes and conflicting financial operations.

The final approved requirement is stronger: **if fresh-pot burning occurs after contributions, every contributor must be refunded from actual successful contribution records.**

For fresh burn with contributions:

1. Freeze new contributions and payout.
2. Set lifecycle `BurnRefundInProgress`.
3. Calculate one entitlement per successful contributor.
4. Exclude unsolicited XLM.
5. Require actual remaining XLM liability coverage.
6. Execute refunds by individual contributor claim.
7. Set lifecycle `Burned` only after the burn status is explicit and the approved refund settlement condition is complete.

For completed-Pot burn:

- Require every member to have received one successful payout.
- Set lifecycle `Burned`.
- Preserve configuration, member, contribution and payout history.
- Do not move XLM or fabricate a refund.

Burned Pots cannot be reopened.

## Failure reviews and refunds

`start_failure_review(pot_id, initiator) -> review_id`

- Any current member may initiate.
- Require no successful payout.
- Require at least one successful contribution.
- Require no active exit, election or failure review that conflicts with membership.
- Freeze:
  - joining;
  - activation;
  - round start;
  - contributions;
  - member exits;
  - curator election;
  - burn actions.
- Snapshot the exact current member set and its count.
- Store the snapshot permanently.

`confirm_failure(pot_id, review_id, member) -> review_status`

- `member.require_auth()`.
- Member must be present in the frozen snapshot.
- Member may confirm only once.
- Vote is final and cannot be withdrawn.
- No deadline or automatic timeout.
- The contract does not infer genuine inability from inactivity.
- Three confirmed conditions are:
  1. zero successful payouts;
  2. refundable funds remain;
  3. all snapshot members have confirmed.

Unanimity creates immutable refund entitlements:

```text
refund_entitlement(member) =
  sum(successful member contributions for this pot)
  - sum(already refunded/claimed amounts)
```

`claim_refund(pot_id, member) -> amount`

- Member must authorize its own claim.
- Refund entitlement must exist.
- Duplicate claim fails.
- Actual contract SAC balance must cover all remaining recorded refund liabilities.
- The claim must transfer to the recorded member address only.
- Transfer and accounting state must commit atomically.
- Failed SAC transfer rolls back claim and liability updates.

After unanimous confirmations but before all claims, lifecycle is `RefundInProgress`. After every entitlement is claimed, lifecycle is `FailedRefunded`. Original records remain.

No failure, cancellation or refund process is allowed after the first successful payout.

## Curator elections

`start_election(pot_id, initiator) -> election_id`

- Initiator must be a current member.
- One open election per Pot.

`vote_curator(pot_id, election_id, voter, candidate) -> election_view`

- Voter must authorize.
- Voter and candidate must be current members.
- Each voter can vote once.
- Votes cannot change.
- Exactly three votes for one candidate elect it immediately.
- Election closes after the third vote.
- No deadline or automatic reset.

A fixed election snapshot is not required; membership changes are frozen or rejected while an election is active. Exit approval is deferred while the election is open.

## Legal acceptance

Before `join_pot`, the frontend requires:

- affirmative acceptance of the applicable Terms and Policy;
- presentation and acknowledgement of the applicable Risk Disclosure;
- presentation of the applicable Privacy notice;
- recording of the applicable Terms, Policy, Risk and Privacy versions.

The join transaction must not proceed until the canonical current document
versions and the affirmative Terms/Policy acceptance are verified.

The contract stores a canonical join acceptance record containing:

- wallet address;
- Pot ID;
- accepted Terms version;
- accepted Policy version;
- Risk Disclosure version and presented/acknowledged status;
- Privacy Policy version presented;
- canonical acceptance reference;
- acceptance timestamp/ledger if available.

Risk Disclosure and Privacy Policy presentation/acknowledgement are not
additional separate Terms/Policy acceptance requirements.

The frontend must not supply an arbitrary hash as proof. The implementation
must use server-issued, pinned canonical document versions and a
verifiable application acceptance reference. Supabase may mirror the record
but cannot calculate join eligibility or replace contract authorization.

Material document changes require renewed Terms/Policy acceptance where
legally appropriate. Risk and Privacy presentation must remain consistent
with the currently displayed and on-chain recorded versions.

## Storage and permanent records

Use:

- Persistent storage for Pot records, members, invitations, contributions, payouts, elections, failure reviews, entitlements and claims.
- Instance storage only for compact shared configuration and counters.
- Never temporary storage for financial or voting records.

Stellar persistent and instance entries require TTL/rent maintenance. Persistent entries archive and instance entries also archive; neither deletion nor persistence is permanent by default. An archived entry must be restored before use.

Recommended maintenance:

- Extend financial and Pot-ID entries whenever the entry is read or written.
- Extend Pot state on every successful financial or lifecycle operation.
- Run a periodic technical maintenance check for high-value entries.
- The maintenance transaction pays rent and does not change authority or state.
- Reconcile archived entries with simulation and restoration; never treat an archived entry as absent.
- Retain event history off-chain as a derived index only.

On-chain permanent means the contract has no deletion operation and the ledger retains/restores financial history under the network rent and archival rules. It is not a guarantee independent of continued rent and access.

## RPC and transaction reconciliation

The frontend must distinguish:

1. wallet approval;
2. submission/PENDING;
3. SUCCESS;
4. FAILED;
5. NOT_FOUND/unknown.

Use bounded read retries for RPC failures. Never blindly retry a financial write.

When submission returns:

- `PENDING` or unknown: save the hash and transaction intent.
- `NOT_FOUND`: remain unknown until the RPC retention window/expiry or contract state resolves it.
- `FAILED`: show failure and reconcile diagnostics.
- `SUCCESS`: read Pot state and verify the expected effect before showing success.

If RPC is unavailable:

- Preserve timestamped reads if available.
- Show read-only degraded state.
- Disable all financial and lifecycle writes.
- Do not derive success from a submit response or timeout.

## XLM representation and limits

- Use 1 XLM = 10,000,000 stroops.
- Contract token amounts are `i128`.
- Classic account and SAC transfer representation remains signed 64-bit stroops.
- No application contribution maximum.
- Creation rejects only arithmetic or protocol representability failures.
- Payout must use checked `active_member_count × fixed_stroops`.
- Payout recipient headroom must be sufficient for the SAC transfer.
- Contribution, payout and refund methods must preserve exact stroop units.

## Authorization and replay prevention

Use `Address.require_auth()` for:

- creator and curator operations;
- joining;
- contributions;
- exit requests and approvals;
- curator votes;
- failure confirmations;
- refund claims.

Use no caller-supplied recipient or amount for payouts/refunds.

Replay protection includes:

- unique Pot ID;
- unique `(PotId, round, member)` contribution;
- unique `(PotId, payout_index)` payout;
- unique `(PotId, election_id, voter)` vote;
- unique `(PotId, review_id, member)` failure vote;
- unique `(PotId, member)` refund claim;
- unique exit request;
- lifecycle and round state checks.

Stale state, wrong Pot ID or inconsistent footprint must fail without changing any Pot.

## Events

Use bounded typed contract events. Suggested events:

- `PotCreated`
- `MemberInvited`
- `InvitationRevoked`
- `MemberJoined`
- `PotActivated`
- `RoundStarted`
- `ContributionReceived`
- `RoundFullyFunded`
- `PayoutExecuted`
- `PayoutFailedOrNotCommitted` is not an on-chain success event
- `RoundCompleted`
- `PotCompleted`
- `ExitRequested`
- `ExitApproved`
- `ExitCompleted`
- `ElectionStarted`
- `ElectionVoteCast`
- `CuratorChanged`
- `FailureReviewStarted`
- `FailureVoteConfirmed`
- `FailureConfirmed`
- `RefundEntitlementCreated`
- `RefundClaimed`
- `PotRefunded`
- `BurnRefundStarted`
- `PotBurned`
- `StorageExtended`

Failed transactions must emit no success event.

## Error categories

Use a stable numbered custom error enum:

- malformed or missing Pot ID;
- duplicate or reused Pot ID;
- invalid member count;
- contribution below 1 XLM;
- amount or payout arithmetic overflow;
- recipient balance or SAC transfer failure;
- not invited or invitation consumed/revoked;
- already member;
- activation incomplete or membership locked;
- wrong round or lifecycle;
- duplicate contribution;
- payout already completed;
- round not fully funded;
- unauthorized actor;
- creator/curator departure blocked;
- exit ineligible or Pot below minimum;
- election already active or completed;
- duplicate vote or ineligible candidate;
- failure review already active;
- member outside failure snapshot;
- duplicate failure vote;
- no successful payout condition violated;
- duplicate refund claim;
- insufficient Pot balance/liability;
- archived or storage state error;
- RPC/transaction uncertainty is application-side, not a contract success state.

## Lifecycle state transitions

```text
AwaitingMembers
  -> ReadyForActivation
  -> Collecting
  -> PayoutReady
  -> BetweenRounds
  -> Collecting
  -> Completed
  -> Burned

Collecting/PayoutReady/BetweenRounds
  -> ExitPending for ordinary member
  -> adjusted Pending/Inactive or continues

AwaitingMembers/ReadyForActivation/Collecting
  -> BurnRefundInProgress
  -> Burned

AwaitingMembers/ReadyForActivation/Collecting
  -> FailureReview
  -> RefundInProgress
  -> FailedRefunded

Completed
  -> Burned

Active post-first-payout:
  no FailureReview, no refund, no exit for creator/curator
```

A completed lifecycle cannot be reopened. A burned lifecycle cannot accept joining, contributions or payouts.

## Testing and verification

Before implementation verification:

- Shared-contract isolation across two or more Pots.
- Pot ID validation and no reuse.
- 3-member and 10-member boundaries.
- Invitation revocation/replacement.
- Duplicate join and duplicate contribution.
- Contribution exactly 1 XLM and fixed amount.
- Direct unsolicited XLM excluded.
- Full-funding transition.
- Permissionless successful payout.
- Unauthorized recipient/amount input rejection.
- Duplicate payout transaction.
- Failed payout rollback.
- Pending round after missing contribution.
- Creator-first payout and joining-order sequence.
- Next-round authorization by either creator or curator.
- Three-vote curator election.
- Failure-review snapshot and one vote per member.
- Membership/funding operations blocked during failure review.
- Individual refund entitlement and duplicate claim.
- Failed refund transfer rollback.
- Fresh-burn without funds.
- Fresh-burn with successful contributions and individual refund.
- Completed-Pot burn without asset movement.
- Pre-payout ordinary member exit refund and roster recalculation.
- Creator/curator pre-payout exit rejection.
- Exit that would reduce members below 3.
- Exit while an election/review is active.
- Terms acceptance version binding.
- Direct contract join bypass prevention.
- Persistent storage TTL, restore and extension.
- Cross-Pot SAC accounting.
- Cross-pot insolvency prevention.
- One Pot payout, exit, burn or refund cannot debit any other Pot.
- Aggregate liability never exceeds actual shared-contract SAC balance.
- Direct unsolicited XLM cannot satisfy another Pot's liability.
- Partial refund, exit and burn claims preserve Pot-held and aggregate invariants.
- Archived-state and RPC outage handling.
- Resource/footpoint limits at 10 members.
- Testnet and compiled-Wasm replay tests.

## Remaining uncertainties

The product decisions are complete. The following technical items require verification rather than a new product decision:

- live Protocol 30 and SDK/CLI compatibility;
- exact Rust 1.100.1 and SDK 30.1.0 compatibility;
- live network resource/fee settings;
- SAC recipient-headroom behavior;
- storage rent and minimum TTL values;
- archive restoration under RPC simulation;
- exact JS SDK/Wallets Kit signing support;
- event and transaction footprint sizes;
- exact `i128` and signed-64-bit XLM headroom constraints;
- whether a single shared-contract balance can meet resource and audit benchmarks.

These items must be proven by later technical verification, not assumed from documentation.

## Technical verification readiness

The dossier is ready to enter technical verification. It is not ready for smart-contract implementation until the verification plan is executed and compatibility risks are resolved.
