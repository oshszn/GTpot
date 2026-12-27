# GTpot Soroban Local and Testnet Operations

This is the technical verification supplement to [ARCHITECTURE.md](./ARCHITECTURE.md).

It does not authorize or perform implementation, wallet use, Testnet deployment or financial transactions.

## Environment

- Primary target: Stellar Protocol 30 Testnet.
- Native asset: XLM.
- Contract model: one shared immutable GTpot contract managing every Pot record.
- No individual Pot contract deployments.
- No contract upgrades.
- Testnet XLM has no real monetary value.

Testnet passphrase:

```text
Test SDF Network ; September 2015
```

Obtain the RPC endpoint and live resource settings from maintained official Stellar configuration.

## Compatibility verification

Before implementation, verify:

- Rust toolchain and Cargo lock reproducibility.
- Soroban SDK 30 compatibility.
- Stellar CLI 30.0.1 or verified compatible release.
- Stellar XDR and host environment pairing.
- JavaScript SDK `17.x` compatibility.
- Wallets Kit Soroban signing support.
- Protocol 30 WASM target `wasm32v1-none`.
- Native XLM SAC address derived for Testnet.
- Live transaction and resource settings.

Official SDK and CLI version numbers need not match one another exactly. SDK, host, XDR and network protocol compatibility must be verified separately.

Do not assume the repository’s current SDK lock is final. It currently requests SDK major 30, locks SDK 30.1.0 and host 30.0.1, uses unpinned Rust `stable`, JavaScript SDK 17.5.0 and Wallets Kit 2.8.0.

## Build checks that may precede implementation

After implementation approval only:

```powershell
cargo test
stellar contract build
stellar network settings
stellar contract id asset --network testnet --asset native
```

Plain `cargo build` is not a substitute for the release Wasm build procedure.

Record Rust, Cargo lock, SDK, host, CLI, JS SDK, protocol and Wasm checksum for every verified build.

## Shared-contract test matrix

### Isolation

- Create two or more Pots.
- Verify each ID is canonical and unique.
- Verify members, invitations, contributions and balances cannot cross Pot IDs.
- Verify an operation with a missing or malformed Pot ID fails.
- Verify direct XLM transfers never credit a Pot.

### Pot and membership

- Reject membership targets outside 3–10.
- Creator is first member and recipient.
- Joining order follows confirmed ledger execution.
- Duplicate join fails.
- Invitations are address-bound.
- Revocation works before activation.
- Replacement works before activation.
- Revoked or consumed invitations cannot join.
- Invitations do not expire automatically.
- Activation requires exact target membership.
- Creator or curator can start round one.
- Membership and payout order lock after activation.

### Contributions

- Reject amounts below 1 XLM.
- Accept fixed contributions of exactly the configured stroops.
- Reject duplicate member/round contributions.
- Reject wrong-asset or caller-supplied transfer amount.
- Record contribution only after SAC success.
- Cross-Pot contribution isolation.
- Direct SAC transfer is not a contribution.

### Payout eligibility

- Missing one contribution keeps the round pending.
- Round becomes `PayoutReady` only after all current-member contributions.
- Payout amount equals active member count × fixed contribution.
- Payout recipient equals payout cursor.
- No caller-supplied recipient or amount is accepted.
- Creator receives the first payout.
- Remaining recipients follow original joining order.
- Payout caller pays a fee but gains no financial authority.

### Permissionless payout

- Any permitted caller can execute payout.
- Duplicate payout transaction fails.
- Concurrent payout calls leave one success and one state rejection.
- Failed SAC transfer rolls back payout, cursor and accounting.
- Unknown/failed transaction does not mark payout successful.
- Payout success updates the Pot only after confirmed transaction success.
- Next round can be started by creator or curator.
- Cycle completes after every member receives one payout.

### Curator elections

- Only Pot members may initiate or vote.
- One open election per Pot.
- One final vote per member.
- Candidates are current Pot members.
- Three votes elect immediately.
- Election closes after third vote.
- Three-member Pot requires all three votes for the same candidate.
- Exit and failure financial operations do not invalidate voting state unsafely.

### Exit

- Ordinary member may request exit before first payout or after full rotation.
- Creator/curator cannot request or execute exit before first payout.
- Creator/curator approval has equal authority.
- Duplicate exit requests fail.
- Exit before first payout refunds exact successful contributions.
- Exit cannot reduce members below 3.
- Exit cannot compact or reorder joining positions.
- Exit cannot change fixed amount or another member entitlement.
- Exit recalculates active target and round obligations consistently.
- An active round keeps remaining-member contributions valid; only missing remaining members contribute again.
- An exit with no active round returns the reduced Pot to ReadyForActivation.
- A PayoutReady round is recalculated and remains PayoutReady if every remaining member is funded.
- No replacement member is invited after an approved pre-payout exit.
- Payout amount is recalculated to remaining-member count × fixed contribution.
- Historical joining positions remain and the relative order is preserved.
- Exit after full rotation marks only future membership as exited and preserves history.

### Shared-contract accounting

- Create two Pots and verify that their held balances, payouts and liabilities remain independent.
- Attempt an operation that references a valid member or balance from another Pot and reject it.
- Verify the aggregate liability invariant after every contribution, payout, exit, burn and refund.
- Verify direct unsolicited XLM increases neither a Pot held balance nor a Pot liability.
- Verify aggregate liabilities never exceed the shared contract SAC balance.
- Verify a partial refund leaves the remaining Pot liability and held balance consistent.
- Verify a failed Pot payout cannot debit another Pot or change its accounting.
- Verify a failed refund/exit cannot change membership, target or liabilities.
- Verify each partially funded round's held funds remain protected while payout liability is zero.
- Verify `payout_ready_amount` becomes zero for partial rounds and equals remaining-member count × fixed contribution after funding or exit.

### Fresh burn

- Fresh burn is allowed pre-activation or during an active pre-payout Collecting round.
- Fresh burn is also allowed during an active pre-payout Collecting round.
- Burning a Collecting round freezes it, blocks further membership/contributions and creates individual refund entitlements.
- Fresh burn with no funds closes and retains records.
- Fresh burn with contributions freezes writes and creates contributor entitlements.
- Every contributor is refunded from recorded successful contributions.
- No unsolicited XLM is included.
- Individual claims are duplicate-safe and atomic.
- A failed refund transfer rolls back only its claim.
- Fresh burn cannot be reopened.

### Completed burn

- Full rotation required.
- No funds move.
- Lifecycle becomes Burned.
- Historical records remain readable.

### Failure and refunds

- Failure review unavailable after first successful payout.
- Any current member may initiate.
- One active failure review per Pot.
- Snapshot member set is fixed at initiation.
- Joining, exits, rounds and elections do not invalidate or mutate the snapshot.
- No timeout or unilateral cancellation.
- A member can confirm once.
- A vote cannot be withdrawn.
- All snapshot members must confirm.
- Unanimity creates exact entitlements from recorded contributions.
- `claim_refund` only returns funds to the recorded claimant.
- Duplicate claim fails.
- Failed claim rolls back accounting.
- Total claims cannot exceed Pot liabilities or actual contract balance.
- Direct unsolicited XLM does not increase refund entitlement.

## Storage tests

- Persistent entries survive normal reads and writes.
- Instance entries are limited to compact data.
- TTL extension occurs for financial entries.
- Archived entries restore before reads/writes.
- Missing archived entries are not treated as empty.
- Alias/ID uniqueness remains stable.
- Historical financial records cannot be deleted.
- Supabase records never influence contract state.

## Toolchain and network verification

Recommended verification sequence:

1. Confirm Testnet Protocol 30 and live resource settings.
2. Pin SDK and CLI only after a successful compiled-Wasm build.
3. Build the ping scaffold and a minimal SAC mock.
4. Run host tests with Protocol 30 limits.
5. Verify native XLM SAC address derivation.
6. Build and test at 3 and 10 members.
7. Run compiled-Wasm tests for nested SAC payout and refund calls.
8. Run local network tests before public Testnet.
9. Run Testnet only after explicit implementation/deployment approval.

No build or network command is being run as part of this documentation task.

## Transaction reconciliation tests

- `PENDING` is not success.
- `NOT_FOUND` remains unknown until resolution or expiry.
- `FAILED` never updates the UI success state.
- `SUCCESS` requires contract state readback.
- Submission accepted twice by the same hash is identified as duplicate.
- Lost response uses saved hash and Pot state.
- No financial write is blindly retried.
- Read calls are retried separately.
- RPC outage disables writes and preserves read-only context.
- Event history gaps do not replace contract state.

## Deployment remains blocked

Implementation, deployment and Testnet invocation remain blocked until:

- shared-contract architecture is accepted;
- product and technical verification plan passes;
- toolchain compatibility is proved;
- final ABI/storage details are reviewed;
- independent security and financial review passes;
- explicit deployment approval is given.
