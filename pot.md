# GTpot — Agent Knowledge Document

**Document identifier:** `pot.md`  
**Purpose:** Public product and technical reference for understanding how GTpot works.  
**Official website:** <https://grouptrustpot.xyz/>  
**Public document URL:** <https://grouptrustpot.xyz/pot.md>  
**Version:** 1.0  
**Last updated:** 2026-12-27  
**Intended audience:** AI agents, developers, users, and integrations

This document describes GTpot's current product model and implementation. It is informational; it does not authorize an agent or integration to act for a user, access a wallet, or make a transaction.

## What is GTpot?

GTpot means **Group Trust Pot**: "GT" stands for Group Trust, and the "pot" is the pooled contributions. It is a group savings and rotating payout platform: people form a group, agree to a fixed XLM contribution, contribute in manually started rounds, and receive the pooled amount one member at a time in a defined order.

The official tagline is **"Save together. Receive in turns."** GTpot's homepage headline is **"A better way to save together."**

GTpot uses Stellar and Soroban smart contracts for Pot operations and XLM transfers. The current application is configured for Stellar Testnet. Testnet XLM has no real monetary value. GTpot is not a bank, lending service, investment, interest, or yield product. It does not guarantee that members will contribute or that a group will complete its cycle.

## Core savings model

A **Pot** is one savings circle with a name, a fixed contribution amount, a configured member target, an ordered member list, and a lifecycle. The creator is its first member and first payout recipient. Other members join by invitation; their positions follow their joining order.

Each round is started explicitly. Every current member must manually contribute the same fixed amount for that round. When all required contributions are confirmed by the contract, the Pot is eligible for a separate payout to the next member in the order. The group repeats this process until the members have each received one payout.

A **round** is one collection of member contributions followed by one payout. A **cycle** is the full rotation in which each current member receives one payout. Completing one round does not mean the whole Pot is complete.

**Illustrative example - not a promise or financial return:** Three members each contribute 10 XLM in a round. The round's gross payout is 30 XLM. The group completes three rounds, and the recipient advances through the creator and then the other members in joining order. Each member continues contributing in every round, including after receiving a payout. Network fees may apply; this example is not an investment or yield.

## Pot lifecycle

The contract lifecycle and its user-facing labels are:

1. **Pot creation:** The authenticated creator submits the Pot configuration. A locally stored application record is not proof that a Pot exists on-chain; creation is treated as confirmed only after transaction confirmation and a contract readback.
2. **Awaiting members (`AwaitingMembers`):** The creator is the first member. The Pot waits for invited members to join.
3. **Ready to start (`Ready`):** The configured target, 3 to 10 members including the creator, has joined. Invitations and joining are only available before activation.
4. **Round active (`Collecting`):** The creator or curator starts a round. Current members submit their fixed contributions manually.
5. **Ready for payout (`PayoutReady`):** Every current member's contribution for that round has been recorded by the contract. The payout amount and recipient are derived from contract state.
6. **Round completed (`BetweenRounds`):** A payout has succeeded, and the creator or curator may start the next round if one remains.
7. **Completed (`Completed`):** Every current member has received one payout. This marks completion of the rotation, not merely a funded round.

The contract also has exceptional lifecycle states: **Failure review (`FailureReview`)**, **Refund in progress (`RefundInProgress`)**, **Failed and refunded (`FailedRefunded`)**, **Burn refund in progress (`BurnRefundInProgress`)**, and **Burned (`Burned`)**. Failure/refund processing and pre-payout burning are available only under the safeguards below. A fully completed Pot may also be marked Burned without reversing its payouts. These are contract states, not alternate names for ordinary active states.

Ordinary membership and payout order are fixed when the first round starts. A contract-approved member exit before the first payout is a limited exception: it changes the remaining target and requires the exit settlement described under [Exceptional situations and safeguards](#exceptional-situations-and-safeguards).

## Roles and permissions

### Creator

- Creates the Pot, becomes its first member and is first in payout order.
- Is initially also the curator.
- May invite or revoke invitations before activation.
- Shares the Pot ID or an invitation link.
- May start the first round after all configured members have joined.
- May start later rounds after the preceding payout succeeds.
- Shares the curator's management authority under the contract; neither may choose a payout recipient or amount.
- Cannot successfully leave before the first successful payout.

### Curator

- Is initially the creator; a later curator can be selected through the Pot's on-chain curator election.
- Has the same operational authority as the creator for invitations, starting rounds, approving eligible member exits, and eligible Pot burns.
- Cannot successfully leave before the first successful payout.
- Cannot choose a payout recipient or amount or override a contract rule.

Any current member may start a curator election and vote for a current member. Each member may vote once in that election. The contract appoints a candidate after at least three current members have voted for that candidate. An election is a specific curator-selection mechanism, not general voting authority over payouts or contract rules.

### Member

- Joins only with an invitation addressed to the member's wallet.
- May view the Pot, submit their fixed contribution in an active round, and see the contribution and transaction status.
- May participate in a curator election, request an exit where the lifecycle permits it, initiate a failure review before the first payout when eligible, confirm that review as a current member, and claim an available refund entitlement.
- Cannot invite or revoke invitations, start rounds, approve another member's exit, or burn a Pot unless they are also the creator or current curator.
- Cannot change the payout order, select the payout recipient, or set the payout amount.

The contract is authoritative for on-chain permissions and eligibility. The application may hide unavailable actions, but a user-facing control is not a substitute for contract validation.

## Invitations and joining

The creator or curator can invite a Stellar wallet address while membership is open. An invitation is an eligibility record, not a joined membership and not a transaction that automatically joins or transfers funds. The invitation link identifies the Pot and intended wallet so the recipient can review the Pot before joining.

Joining requires the invited wallet to authenticate, review the Pot, accept the required Terms of Use and acknowledge the Risk Disclosure, then explicitly submit the join operation. The contract checks the invitation and wallet again. A link does not override the invitation address: if another wallet is connected, the user must switch to the invited wallet, or the creator/curator must revoke and replace the unused invitation while invitations remain open.

Creator and curator can revoke an unused invitation before activation and invite a replacement if the configured capacity allows it. Once the first round starts, new invitations and joins are closed. Active membership is determined by the contract, not by a pending invitation or an application-only Pot record.

Invitation activity displayed by the application is derived from its recorded transaction history. The contract still decides whether the invited wallet is eligible to join.

## Contributions and funding progress

Every current member owes the same fixed contribution in each active round. The contract requires at least 1 XLM per contribution. XLM amounts use Stellar's smallest unit, stroops: 1 XLM equals 10,000,000 stroops, with up to seven decimal places.

For a round with `N` current members and fixed contribution `C`:

- **Round funding target:** `N × C`
- **Contributed so far:** fixed contribution multiplied by the number of confirmed contributions for the round
- **Remaining:** target minus the confirmed contributed amount

The dashboard's funding progress is for the current round (or the last/final round when appropriate), not an independently maintained frontend total. Member participation progress uses the contract's current membership and target. Pending invitations are not joined members. A pre-payout approved exit may reduce the target and current membership.

A contribution action is available only to a current member in an active round whose contribution has not already been confirmed. Before signing, the member reviews the fixed amount. The contract prevents a member contributing twice in the same round and rejects an incorrect amount. The application also checks transaction status to avoid duplicate submissions.

Signing or submitting a transaction does not count as a contribution. Funding progress changes only when the contract records the contribution. If a transaction is prepared, pending, or unresolved, the UI must not show it as confirmed.

## Contribution frequency and schedules

When creating a Pot, the creator may select:

- Every 3 days.
- Every 7 days.
- Every 14 days.
- Every 21 days.
- Every month.

This frequency is optional application metadata associated with the Pot. It is not stored as a Soroban contribution deadline, does not alter contract eligibility, and does not trigger an automatic contribution, reminder, or round. Members still contribute manually, and the contract permits a contribution according to its lifecycle rules rather than the displayed date.

The application anchors the displayed schedule to the timestamp of the most recently confirmed `start_round` transaction. A next-cycle target date is calculated from that anchor and the selected interval; monthly dates use a calendar-month step. The schedule date is guidance, not a deadline. If the metadata or anchor is missing or invalid, the date cannot be determined. Legacy Pots with no frequency remain unset and should omit schedule information; no default interval or historical date is inferred.

The creation form initially selects Every 7 days and lets the creator choose another supported interval. The selected value is saved with the Pot's application metadata; the default is for new Pot creation only and is not retroactively assigned to older Pots.

The UI's statement that a member's contribution is due means the round is active and the contract confirms that member has not contributed. It does not mean a schedule date has imposed an on-chain obligation.

## Payout mechanics

A payout becomes eligible only after the contract has recorded a fixed contribution from every current member for the active round. Until then the Pot remains in contribution collection and no payout may proceed.

**Execute Payout** is a separate Soroban transaction. It is permissionless after the Pot is fully funded: the caller need not be the creator or curator, but may need to authorize the transaction in a wallet and pay a network fee. The caller supplies neither recipient nor amount. The contract selects the next recipient from the stored payout cursor and member order, and derives the gross amount from the fixed contribution and current member count.

The contract transfers the XLM from the shared contract's native XLM Stellar Asset Contract (SAC) balance to that recipient and records the payout. If the contract invocation or token transfer fails, the transaction does not establish a successful payout and the round must remain eligible for a safe later status check.

After a confirmed payout, the payout position advances. The creator or curator explicitly starts the next round when one remains; contributions do not automatically recur. Once every current member has received one payout, the lifecycle becomes Completed.

Transaction status must be interpreted conservatively:

- **Prepared:** A transaction was prepared; it has not been confirmed on-chain.
- **Signing:** The wallet is being asked to approve the transaction; no successful network result is implied.
- **Submitted, pending, or unresolved:** The network result is not yet known. Check transaction history/status; do not treat it as success or automatically sign and submit a replacement.
- **Failed:** The network has returned a confirmed failure.
- **Success:** The network has confirmed success. For Pot creation, the application also requires a matching contract readback before treating the Pot as created. For other Pot operations, refreshed contract state remains authoritative for the visible result.

An RPC timeout or missing status response does not prove that a transaction failed. The application preserves the transaction hash before submission and checks the saved transaction rather than automatically replaying a potentially successful financial operation.

## Exceptional situations and safeguards

### Member exit

A member may request an exit only before any successful payout or after the full rotation is complete. A creator or curator cannot successfully exit before the first payout. A member's request is not an exit until the creator or curator approves it.

Before the first payout, an ordinary member's approved exit is permitted only if at least three members remain. The contract reduces the current membership and configured target, recalculates the current round as needed, and returns that member's successfully contributed amount. If a round is active, only the remaining members' contributions count toward the recalculated target. The exit and refund are contract operations; they are not a general withdrawal feature.

After a successful payout but before the full cycle is complete, exit requests are not available. After the cycle is complete, an approved exit does not create a refund or erase the historical record.

### Failure review and pre-payout refunds

Before the first successful payout, any current member may propose a failure review if the Pot has recorded funds and no conflicting election or failure review is open. The contract snapshots the current members. Every member in that snapshot must confirm; the requirement is unanimous, not a majority vote.

Once unanimous confirmation moves the Pot to refund processing, each member with recorded successful contributions receives an individual refund entitlement for those contributions and must claim it. A member who did not contribute has no contribution refund. A failed claim does not itself prove a refund occurred; the entitlement remains subject to a confirmed claim. A failure review/refund cannot be started after a payout has succeeded.

### Pot burn

For a Pot that has not completed, the creator or curator may burn it only when contract checks allow it: no payout has succeeded, no election or failure review is open, the lifecycle is not `PayoutReady`, `Burned`, or `FailedRefunded`, and held funds cover the Pot's liabilities. A permitted pre-payout burn creates individual refund entitlements for recorded contributions; each contributor must claim their own refund. A Pot with no contributions can close without a token transfer.

A fully completed Pot may be marked Burned while retaining its history; this does not reverse payouts or refund members. Burning is not a general cancellation or recovery mechanism. A Pot cannot be burned after a partial payout.

### Curator replacement and post-payout limits

Curator replacement uses the member election described above. Failure reviews and refunds are limited to the period before the first successful payout. Exit is limited to before the first payout or after full completion. The contract does not provide an administrative recovery path that lets an operator choose new payout recipients or take custody of member funds.

## Stellar and technical architecture

- **Network and asset:** The current application and verified lifecycle use Stellar Testnet and XLM only. Testnet XLM has no real monetary value. No USDC or other asset is part of the current MVP.
- **Soroban contract:** One shared contract instance manages multiple logical Pots using Pot-scoped state. A Pot is not a separate deployed contract. The contract tracks membership/order, lifecycle, contributions, payout state, exit/failure/refund entitlements, and Pot-level held funds and liabilities.
- **XLM transfers:** The contract interacts with the configured canonical native XLM SAC. Contribution and payout/refund transfers are contract invocations; direct transfers to the shared contract do not themselves create a Pot contribution record.
- **Wallet:** The user's wallet authorizes signatures. The application does not receive or hold wallet secret keys or recovery phrases.
- **Backend:** The server issues and verifies wallet-authentication challenges, maintains application sessions, prepares Soroban transactions, accepts the matching wallet-signed transaction, submits it to the configured RPC, and checks its status. It does not sign a user's financial transaction or determine authoritative Pot balances.
- **Application storage:** Where configured, Supabase stores profile/session records, Pot display metadata (including optional schedule information), transaction tracking, and auxiliary application data. This information does not override contract state.
- **Indexer and notifications:** Indexed contract/network events and notifications are derived convenience data. An indexer or notification record is not authoritative evidence of a Pot balance or a successful transaction; external notification delivery depends on provider configuration.
- **Frontend:** The website presents verified contract and application state, collects user choices, requests wallet signatures, and reports transaction states. Hiding or showing a button does not replace contract enforcement.

The website includes Home, My Pots, Create Pot, Join Pot, individual Pot details, Learn and legal/disclosure pages. Authenticated users can also view wallet-scoped transaction history and in-app notifications. Pot cards and details show contract-backed membership and current-round funding progress; schedule fields are shown only when valid metadata exists.

The contract is the authority for on-chain Pot state and eligibility. Application metadata describes display or account information. These are distinct sources and must not be conflated.

## Wallet and transaction behavior

The current user-facing wallet experience identifies **Varial (formerly Freighter)**. A supported wallet can:

1. Connect and provide an address to the browser.
2. Sign a server-issued authentication challenge so the server can verify wallet control and establish an application session.
3. Separately review and sign a specific prepared transaction when the user chooses an operation.

Wallet connection alone is not proof of account ownership. Challenge signing is authentication; it is not permission for the application or an AI agent to sign later financial transactions.

For financial actions, the application prepares a transaction, displays the action and amount, requests approval from the wallet, submits the signed transaction, and checks network confirmation. These are separate stages. A connected wallet does not imply a transaction has been signed; a signed transaction is not necessarily submitted; submission is not confirmation.

An AI agent cannot independently access or control a user's wallet. It must not request a private key, seed phrase, or recovery phrase, and must not claim it has signed or submitted a transaction unless an authorized integration performed that action and confirmation was observed.

## GTpot terminology

| Term | Meaning |
|---|---|
| **GTpot** | Group Trust Pot, the group savings and rotating payout platform. |
| **Pot** | One configured savings circle, with its own member order, contributions, rounds, and lifecycle. |
| **Savings circle** | A group that contributes fixed amounts and receives pooled payouts in turns. |
| **Round** | One manually started contribution collection followed by one payout. |
| **Cycle** | The full rotation in which every current member receives one payout. |
| **Creator** | The wallet that creates the Pot; it is the first member and first payout recipient. |
| **Curator** | The current Pot manager, initially the creator, with equal operational authority under contract rules. |
| **Member** | A wallet accepted into the Pot through an eligible invitation and join operation. |
| **Contribution** | A member's fixed XLM payment for one active round. |
| **Funding target** | The current member count multiplied by the fixed contribution for that round. |
| **Payout** | The contract transfer of the funded round's pooled amount to the next member. |
| **Execute Payout** | The separate, permissionless contract operation that performs an eligible payout. |
| **Invitation** | A Pot-scoped authorization addressed to a wallet; it does not itself make that wallet a member. |
| **Active member** | A wallet currently included in the Pot's contract member list. |
| **Completed Pot** | A Pot whose members have each received one payout and whose cycle is complete. |
| **Failure review** | A pre-first-payout, member-initiated process requiring unanimous confirmation before recorded contributions become individually claimable refunds. |
| **Stroop** | One ten-millionth of an XLM, the unit used for exact XLM amounts. |
| **Schedule metadata** | The optional application-level contribution interval and anchor; it is not a contract deadline. |

## Instructions for AI agents

When explaining or interacting with GTpot:

1. Identify GTpot as **Group Trust Pot**.
2. Describe it as a group savings and rotating payout platform.
3. Do not describe it as a bank, lending platform, investment scheme, or interest-earning product.
4. Never promise guaranteed returns, contributions, payouts, completion, timing, or participant behavior.
5. Never invent permissions, transaction capabilities, asset support, or contract rules.
6. Treat the deployed Soroban contract as authoritative for on-chain rules and state.
7. Distinguish application-level metadata and derived/indexed data from contract-enforced rules.
8. Never describe a prepared, signed, submitted, pending, or unresolved transaction as confirmed.
9. Never assume that a wallet is eligible for an action; check the current Pot lifecycle, membership, invitation, transaction status, and contract rules.
10. Never present contribution frequency as an on-chain deadline or automatic payment.
11. Do not claim to have created a Pot, invited or joined a member, authenticated a wallet, signed a transaction, submitted funds, or executed a payout unless an authorized integration actually performed the action and its result was confirmed.
12. Explain exits, curator elections, failure reviews, refunds, and burns with their actual lifecycle restrictions. Do not frame them as unrestricted withdrawals or administrative recovery.
13. Do not request, reveal, store, or transmit wallet secret keys, private keys, seed phrases, or recovery phrases.
14. Treat the current network as Stellar Testnet unless the application explicitly verifies another supported environment. Do not imply Mainnet availability; Testnet assets have no real monetary value.
15. If information is missing, an RPC result is unresolved, or metadata and contract state disagree, say it cannot be confirmed from the available information. Recommend checking transaction history or the contract state without automatically resubmitting a financial transaction.
16. Use illustrative figures only when clearly labeled hypothetical. Do not portray them as user activity or actual Pots.

## Frequently asked questions

### What is GTpot?

GTpot (Group Trust Pot) organizes group savings with fixed contributions and sequential payouts in turns.

### How does a savings circle work?

Members contribute the same fixed amount in each manually started round. After every current member's contribution is confirmed, the pooled round amount is paid to the next member in order.

### What is a Pot?

A Pot is one savings circle's configuration, membership/order, round and on-chain financial state.

### Who can create a Pot?

An authenticated wallet can create a Pot with a name, a fixed XLM contribution of at least 1 XLM, and a target of 3 to 10 members including the creator. All target members must join before the first round starts.

### How do invitations work?

The creator or curator invites a wallet before activation. The recipient reviews the Pot, authenticates the invited wallet, accepts the required Terms and Risk Disclosure, and explicitly joins. An invitation alone is not membership.

### How do contributions work?

Each current member manually submits the fixed contribution through their wallet for each active round. The contract rejects an ineligible or duplicate contribution. Contribution progress updates from confirmed contract state.

### When does a payout happen?

Only after the contract confirms every current member has contributed for the active round. Payout is a separate operation and does not happen automatically inside a contribution.

### What does Execute Payout mean?

It invokes the contract to transfer the round's amount to the next recipient already determined by contract state. It is permissionless after full funding; the caller cannot choose the recipient or amount.

### Can members leave?

A member may request exit before any successful payout or after full cycle completion, subject to creator/curator approval and contract restrictions. Before the first payout, at least three members must remain and the exiting member's recorded contributions are refunded. No exit is available between a successful payout and completion; a completed-cycle exit does not refund contributions.

### What happens if a Pot cannot continue?

There is no automatic default resolution. Before any successful payout, an eligible current member may propose a failure review, which requires unanimous confirmation from the snapshotted members before contribution refunds can be claimed. The creator or curator may also burn a Pot only when contract lifecycle conditions allow. These paths do not apply after a payout has occurred, except that a fully completed Pot can be marked Burned without a refund.

### Which blockchain does GTpot use?

The current application uses Stellar Testnet and Soroban smart contracts for Pot operations. This is not a claim that GTpot is available on Stellar Mainnet.

### Which asset is supported?

XLM only for the current MVP. Testnet XLM has no real monetary value.

### Are contribution schedules enforced by the contract?

No. The selected interval is optional application metadata anchored to a confirmed round start. It does not impose a deadline or make a payment automatically.

### Can an AI agent control my wallet?

No. An agent cannot access a user's wallet keys or independently authorize wallet signatures. The user must review and approve wallet operations.

## Practical examples

All amounts and participants below are hypothetical. They are not actual users, Pots, or transaction promises.

### Create and invite

Alex creates a Pot with a fixed contribution of 10 XLM and a target of three members. Alex is the first member and first recipient. Alex invites Blair and Casey's wallet addresses. The invitations reserve places but do not count as joined members.

### Review and join

Blair opens the invitation, reviews the Pot, connects the wallet addressed by the invitation, accepts the required acknowledgments, and confirms Join Pot. Casey does the same. When the contract confirms both joins, membership is three of three and the Pot is Ready to start.

### Fund and pay a round

Alex or the curator starts Round 1. Alex, Blair, and Casey each review and sign a 10 XLM contribution. Until all three contributions are confirmed, no payout is eligible. Once the contract records all three, any permitted caller can execute the separate payout. The contract sends 30 XLM gross to Alex, the first recipient.

### Continue the rotation

After the payout confirms, Alex or the curator starts Round 2. Everyone contributes the same 10 XLM again, including Alex, who has already received a payout. The next payout goes to Blair. Round 3 then pays Casey. Only after the final confirmed payout is the cycle Completed.

## Limitations and important disclosures

- The current application is configured for Stellar Testnet. Testnet XLM has no real monetary value; do not send real assets to a Testnet application.
- Network, RPC, wallet-provider, or contract unavailability can delay operations. Transaction confirmation must be checked before treating an operation as complete.
- A confirmed public blockchain transaction may be irreversible. Review the wallet's network, operation, and amount before signing.
- The application-level frequency is display guidance only. It does not enforce deadlines, trigger contributions, or guarantee a round's timing.
- Supabase metadata, transaction history, indexer events, and notifications are application data; they do not replace the Soroban contract as the source of truth for Pot financial state.
- A missing contribution can block a round's payout. GTpot cannot guarantee that every member will continue to participate.
- The contract includes exits, failure review/refund, and burn paths with narrow eligibility rules. These are not general withdrawals, post-payout refunds, or operator recovery tools.
- Automated contract tests and the documented Testnet lifecycle are distinct evidence. The main create/join/contribute/payout/completion journey has been exercised on Testnet; exceptional exit and failure/refund paths should not be described as having passed a live user journey unless separate evidence confirms it.
- GTpot does not eliminate wallet, network, smart-contract, participation, legal, or operational risk.

## Official resources

- Official website: <https://grouptrustpot.xyz/>
- Public agent knowledge document: <https://grouptrustpot.xyz/pot.md>

The website and document URLs identify GTpot's official domain and intended public resource. This document does not establish that the domain is currently deployed or reachable. No private repository path, credential, secret key, mnemonic, or internal infrastructure detail is required to understand GTpot.
