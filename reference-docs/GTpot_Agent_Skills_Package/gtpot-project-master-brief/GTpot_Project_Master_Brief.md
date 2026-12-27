# GTpot Project Master Brief

**Document role:** Authoritative project-wide context for GTpot (Group Trust Pot): identity, positioning, messaging, website/content decisions, UX direction, product context, development status, handoff constraints and outstanding work.

**Last consolidated:** 22 December 2026  
**Companion skill:** `SKILL.md` in this folder  
**Companion technical reference:** `../gtpot-product-technical-specification/GTpot_Product_Technical_Development_Specification.md`

## How to use this document

Read this brief before making project-wide changes. It preserves the detailed original handoff as a historical baseline, while the authoritative update register below identifies later decisions that supersede earlier wording. When a conflict exists, apply the precedence rules and update register first. Do not silently delete historical decisions or revive superseded proposals.

## Source-of-truth precedence

1. The user's latest explicit decision in the current conversation or a later dated project decision.
2. The **Authoritative updates and supersession register** in this document.
3. The companion **GTpot Product & Technical Development Specification** for detailed product behavior and engineering constraints.
4. The preserved original project handoff and original MVP proposal, which provide context and historical detail but may contain earlier proposals.
5. Agent recommendations, which are non-binding until explicitly approved.

If two sources remain inconsistent and no later decision resolves the conflict, mark the issue **OPEN — USER CONFIRMATION REQUIRED**. Do not guess.

## Authoritative updates and supersession register

These updates reflect later decisions and must take precedence over contradictory statements in the preserved original source.

| Topic | Current authoritative decision | Supersedes / clarification |
|---|---|---|
| Official name | **GTpot**; full name **Group Trust Pot** | Preserve exact capitalization. |
| Official tagline | **Save together. Receive in turns.** | Supersedes the earlier “Pot in. Pay out.” as the official tagline. The older phrase may appear only as historical/previous copy, not as the current official tagline. |
| Homepage headline | **A better way to save together.** | Keep distinct from the official tagline. |
| MVP asset | **XLM only** on Stellar Testnet | USDC and multi-asset support are excluded from the MVP, despite appearing in the original proposal. |
| Payout order | Sequential: creator first, then members in joining order | No custom payout-order selector in the MVP. |
| Payout initiation | Permissionless payout execution after a round becomes fully funded | The caller cannot choose recipient or amount and pays its own fee. Automatic payout inside contribution is excluded. |
| Contract architecture | One shared immutable Soroban contract manages every Pot through pot-scoped records | No individual Pot contract is deployed in the MVP. |
| Round progression | Creator or curator starts a round; a fully funded round becomes payout-ready; any permitted caller executes payout | No recurring scheduler or automatic collection. |
| Contribution | Same fixed amount for every member in every round; manually submitted | No variable amounts, contract-enforced recurring payment schedules, deadlines or late penalties. A display-only group schedule preference is authorized for the current UX phase; it does not change contribution eligibility or contract behavior. |
| Contribution schedule metadata | Optional application-level interval: every 3, 7, 14 or 21 days, or every calendar month | Persisted Pot metadata anchored to the confirmed `start_round` transaction for the current round; display/reminder guidance only. It is not a deadline, contract rule or automatic payment. Legacy Pots remain unset. |
| Wallet naming | **Varial (formerly Freighter)** in current user-facing copy where the latest UI decisions apply | Older documents refer to Freighter. Preserve the technical package/API name where required, but do not use outdated user-facing branding. Verify actual wallet compatibility in code. |
| Frontend/session phase | Finish current frontend and wallet/account/session work before Supabase integration; do not add Supabase in the current phase | Supabase is a later, separate integration phase, not a prerequisite for the current work. |
| Backend before Supabase | Use a lightweight, modular temporary backend/data layer if required for signed wallet authentication and profile/session persistence; keep it replaceable | Do not pretend a browser-only wallet connection proves identity. SEP-10-style signed challenge issuance and server-side verification require a server-side component. Exact implementation remains subject to code inspection. |
| Smart contract sequence | Begin Soroban/Rust contract work after the current frontend/backend phase and the later Supabase integration phase | Do not start contract implementation prematurely or mix it into the current frontend/backend task. |
| Current development truth | Implementation status must be verified from the actual repository, running app, tests and deployed network state | Planning documents do not prove that any feature is implemented. |

## Current development sequence

1. Complete and verify the current website/frontend and wallet/account/profile/session backend **without Supabase**.
2. Keep temporary persistence/authentication services modular so the later migration is manageable.
3. Integrate Supabase in a dedicated subsequent phase for the data/authentication needs that are actually required. Do not assume every existing backend responsibility must move to Supabase without examining the architecture.
4. Design and implement the Soroban smart contract in Rust against the approved product rules.
5. Test contract behavior and the end-to-end flow on Stellar Testnet.
6. Integrate the frontend, Supabase services and deployed contract; verify all transaction and data states.
7. Prepare the judge-ready README, public repository and verified deployment evidence.

This sequence is a project plan, not a claim that any stage is complete. The latest user instruction is to finish the current non-Supabase phase first.

## Additional current implementation constraints

- Never request or store a wallet secret key or recovery phrase.
- A wallet address alone is not proof of ownership. Where account/profile creation or authenticated sessions depend on ownership, use a signed challenge and server-side signature verification (SEP-10-compatible flow or the confirmed equivalent).
- A successful wallet connection and a verified authenticated session are separate states. Do not create a trusted profile/session before ownership verification.
- Returning verified wallets should resolve to the same persistent profile; exact profile fields and database schema must be confirmed from the current implementation/specification.
- Logout must invalidate/end the application session and return the UI to the disconnected state. Do not claim on-chain disconnection or delete the wallet itself.
- Do not add wallet connect providers, social sign-in, email sign-in, or other identity methods unless specifically approved.
- Do not begin smart-contract work during the current frontend/backend-without-Supabase phase.
- Do not add Supabase now; prepare for its later integration only.
- Preserve the existing project and architecture unless the user explicitly requests a rebuild. Inspect before editing; avoid destructive rewrites.

## Current brand and communication rules

- Brand: **GTpot — Group Trust Pot**.
- Official tagline: **Save together. Receive in turns.**
- Homepage headline: **A better way to save together.**
- Earlier official tagline “Pot in. Pay out.” is superseded.
- Keep the public brand clear, premium, professional, accessible and concise.
- Explain the group-savings experience before leading with blockchain terminology.
- Do not claim guaranteed payouts, zero risk, fully trustless operation, guaranteed participation, interest, yield or investment returns.
- Do not publish fabricated metrics, testimonials, partner logos, live users, transactions, contract addresses, social links or operational support contacts.
- Distinguish marketing copy from product instructions and network/transaction disclosures.
- Stellar Testnet should not dominate the marketing hero; disclose it clearly in application and transaction contexts and appropriately in the footer.
- Public GitHub is required for hackathon submission/development but is not to be placed in public website navigation/footer unless the user changes that decision.

## Status vocabulary

Use these labels consistently:

- **CONFIRMED** — explicitly supplied or confirmed by the user.
- **APPROVED** — a specific decision the user selected or explicitly accepted.
- **RECOMMENDED** — an agent proposal not yet approved.
- **DEMO** — fictional/illustrative content, never live user or blockchain data.
- **DYNAMIC** — supplied or calculated at runtime from the actual app/contract.
- **PLACEHOLDER** — temporary value awaiting a real value.
- **PENDING CONFIGURATION** — requires an account, destination, deployment or configuration.
- **FUTURE** — outside current MVP or reserved for later.
- **UNKNOWN / REQUIRES CONFIRMATION** — not established; do not guess.
- **LEGAL REVIEW REQUIRED** — must be checked against actual operations and applicable law.
- **OPEN — USER CONFIRMATION REQUIRED** — conflicting or missing decisions cannot be resolved from available sources.

## Change-control rule

When the user makes a new decision, update the relevant authoritative section and add a dated entry to the change log. If it supersedes an earlier decision, identify the earlier wording as superseded rather than leaving both as equally current. Do not overwrite historical source material without preserving provenance.

## Original handoff preserved below

The following is the full original **GTpot — Complete Project Context and Production Handoff Brief** supplied as Document 1. It is retained in full for detailed website copy, route descriptions, UI states, legal requirements, asset requirements, design direction, implementation checklist and outstanding questions. Where it conflicts with the authoritative updates above or later approved project decisions, the updates above take precedence.

---

\# GTpot — Complete Project Context and Production Handoff Brief



\*\*Purpose:\*\* Self-contained transfer of the decisions, content, specifications and outstanding work established in the previous GTpot conversation. Copy this brief into a fresh Agent Mode conversation and provide the original desktop UI/UX reference image again.



\*\*Current scope:\*\* Project context, website content, product rules and production requirements. This brief does not claim that the application, smart contract, integrations, assets, website or deployment have been implemented or verified.



\---



\## Status Labels



Use these labels throughout the project:



\| Label | Meaning |

\|---|---|

\| \*\*CONFIRMED\*\* | Official information supplied or explicitly confirmed by the user. |

\| \*\*APPROVED\*\* | A specific content, product or design decision selected by the user, or a recommendation the user explicitly delegated and accepted. |

\| \*\*RECOMMENDED\*\* | A proposal developed during planning that has not been explicitly approved as final copy or functionality. |

\| \*\*DEMO\*\* | Illustrative content; not live product, user or blockchain data. |

\| \*\*DYNAMIC\*\* | Content supplied or calculated by the application at runtime. |

\| \*\*PLACEHOLDER\*\* | Temporary content reserved for a production value. |

\| \*\*PENDING CONFIGURATION\*\* | Requires a real account, destination, deployment detail or other configuration. |

\| \*\*FUTURE\*\* | Outside the current MVP scope or reserved for later development. |

\| \*\*UNKNOWN / REQUIRES CONFIRMATION\*\* | Not established by the conversation and must not be guessed. |

\| \*\*LEGAL REVIEW REQUIRED\*\* | Draft requirements or proposed content that must be reviewed against actual operations and applicable law before publication. |



\*\*Accuracy rule:\*\* Do not present proposed functionality as implemented, a placeholder as operational, or a recommendation as an approved decision.



\---



\# SECTION 01 — PROJECT OVERVIEW



\## 1.1. Project identity



\| Property | Information | Status |

\|---|---|---|

\| Official project name | \*\*GTpot\*\* | CONFIRMED |

\| Full name | \*\*Group Trust Pot\*\* | CONFIRMED |

\| Meaning of “GT” | Group Trust | CONFIRMED |

\| Meaning of “pot” | The pooled contributions collected from participating members | CONFIRMED |

\| Official domain | \`grouptrustpot.xyz\` | CONFIRMED |

\| Product category | Rotating group savings application | CONFIRMED |

\| Blockchain | Stellar | CONFIRMED project direction; implementation requires verification |

\| Smart contract platform | Soroban | CONFIRMED project direction; implementation requires verification |

\| Intended wallet | Freighter | CONFIRMED project direction; integration requires verification |

\| Current development network | Stellar Testnet | CONFIRMED |

\| Official tagline | \*\*Pot in. Pay out.\*\* | APPROVED |

\| Current product stage | Hackathon MVP | CONFIRMED |



\## 1.2. Core concept



GTpot is a digital rotating savings application. A group creates a pot, agrees to a fixed contribution amount, and contributes that amount during each round. Once all required contributions for a round have been received, the pot creator can initiate a payout to the next member in the defined order.



The process repeats until each member has received one payout.



GTpot is intended to combine a familiar group savings process with clear participation records, defined payout rules and Stellar-based transactions.



\## 1.3. Problem being solved



Traditional rotating savings groups—also known in different communities as ajo, susu, merry-go-round or pot systems—often depend on informal processes. The original problem statement identified:



\- Reliance on personal trust without shared records.

\- Manual tracking of who has paid.

\- Risk of payment delays or disputes.

\- Lack of a transparent public record.

\- Friction associated with cash or conventional banking.



These traditional terms describe the wider background of the problem. The user selected \*\*universal positioning\*\* for GTpot’s public brand messaging; the website should not depend on a particular regional or cultural identity.



\## 1.4. Proposed solution



GTpot gives members a way to:



\- Create and configure a savings pot.

\- Invite other members using a Pot ID or invitation link.

\- View the contribution amount, membership and payout order.

\- Submit fixed contributions in manually managed rounds.

\- Track which members have paid or remain pending.

\- View pot and payout history.

\- Initiate eligible payouts through the creator, with the recipient determined by the payout order.



The planned implementation uses a Soroban contract on Stellar. The actual contract behavior must be verified before the website claims that a feature is implemented.



\## 1.5. Target audiences



Original target audiences:



\- Friends and family groups.

\- Community associations.

\- Small cooperatives.

\- Informal savings groups.

\- People who want an organized way to run a rotating savings circle.



\*\*Messaging decision:\*\* Present GTpot as universal and understandable to people across different regions. General terminology such as “group savings,” “savings circle,” “contribution,” “round” and “payout” should lead the public-facing copy. Traditional terms may be explained in educational content but should not define the main brand.



\## 1.6. Main value proposition



GTpot aims to make group savings more organized and easier to follow by presenting contribution status, payout order and savings-cycle progress in one interface, with the planned use of Stellar for on-chain transactions and records.



Do not make unsupported claims such as “guaranteed payouts,” “zero risk,” “fully trustless,” or “guaranteed participation.”



\## 1.7. Project objectives



The project objectives are to:



\- Complete a tightly scoped, usable hackathon MVP.

\- Demonstrate the full create, join, contribute and payout flow on Stellar Testnet.

\- Provide a clear responsive web experience on desktop and mobile.

\- Give users and hackathon judges enough information to understand and test the product.

\- Produce a public GitHub repository and clear README for the hackathon submission.

\- Avoid presenting the Testnet demonstration as a production-ready financial service.



\## 1.8. Original definition of done



The original MVP definition of done requires that:



1\. A user can create a pot.

2\. Other users can join and contribute.

3\. Once all required members have paid, an eligible payout can be made to the correct recipient.

4\. The dashboard shows pot status, member contributions and payout history correctly.

5\. The end-to-end flow works on Stellar Testnet.

6\. The README allows a judge to test the project without needing private guidance.



The underlying application, deployment and smart contract have \*\*not\*\* been verified as complete in the conversation.



\---



\# SECTION 02 — BRAND IDENTITY AND MESSAGING



\## 2.1. Official identity



\| Element | Approved content |

\|---|---|

\| Brand name | \*\*GTpot\*\* |

\| Full name | \*\*Group Trust Pot\*\* |

\| Official domain | \`grouptrustpot.xyz\` |

\| Official tagline | \*\*Pot in. Pay out.\*\* |

\| Approved homepage headline | \*\*A better way to save together.\*\* |

\| Approved hero description | \*\*Group savings, made simple and accessible with GTpot. Powered by Stellar.\*\* |

\| Primary brand value | Trust |

\| Supporting brand value | Accessibility |

\| Brand personality | Premium and professional |

\| Messaging balance | 85% brand-first; 15% product-focused |

\| Audience positioning | Universal |



The spelling \*\*GTpot\*\* is the standard brand spelling. Do not casually change it to “GTPot,” “Gtpot,” or “GT Pot.”



\## 2.2. Messaging direction



\- Introduce the savings experience before explaining blockchain.

\- Use Stellar as the technology supporting GTpot, not as the primary brand identity.

\- Give the public marketing experience a clean, professional, brand-first feel.

\- Use product-focused details where they help users understand an action, rule or limitation.

\- Communicate trust through visible, accurate product behavior rather than unsupported assurances.

\- Use clear language that does not require advanced financial or blockchain knowledge.

\- Explain network status where it is relevant to transactions, not as a prominent marketing badge.



\## 2.3. Tone of voice



GTpot should sound:



\- Professional, confident and clear.

\- Concise and informative.

\- Accessible without being overly casual.

\- Transparent about transaction requirements and product limitations.

\- Human rather than full of technical jargon.



Avoid exaggerated claims, excessive exclamation marks, unsupported assurances and unnecessary Web3 terminology.



\## 2.4. Internal positioning statement



The following was suggested to guide content, but was not explicitly approved as public-facing copy:



\> GTpot is a modern rotating savings platform that makes saving together more transparent, accessible and organized through a simple financial experience built on Stellar.



\*\*Status: RECOMMENDED, not a separately approved tagline.\*\*



\## 2.5. Terminology



Use the following terminology consistently:



\| Concept | Standard term |

\|---|---|

\| Application | GTpot |

\| Group savings arrangement | Pot |

\| General savings model | Savings circle |

\| Pot creator and first payout recipient | Pot Creator |

\| Participant | Member |

\| Authorized manager | Admin, where necessary |

\| Required payment | Contribution |

\| Action of paying | Contribute |

\| Individual collection period | Round |

\| Full sequence of rounds | Cycle |

\| Collected contributions | Pot balance |

\| Distribution of funds | Payout |

\| Person receiving payout | Recipient |

\| Recipient sequence | Payout order |

\| Unique identifier | Pot ID |

\| Shareable URL | Invitation link |

\| User’s pots | My Pots |

\| Historical record | Transaction History |

\| Contribution complete | Paid |

\| Contribution outstanding | Pending |

\| Finished savings cycle | Completed |



Standard action labels include \*\*Create Pot\*\*, \*\*Join Pot\*\*, \*\*My Pots\*\*, \*\*View Pot\*\*, \*\*Contribute\*\*, \*\*Invite Members\*\*, \*\*Copy Pot ID\*\*, \*\*Copy Invitation Link\*\*, \*\*Execute Payout\*\*, \*\*Start Next Round\*\*, \*\*View History\*\*, \*\*Connect Wallet\*\* and \*\*Disconnect Wallet\*\*.



\---



\# SECTION 03 — PRODUCT FUNCTIONALITY AND MVP SPECIFICATIONS



\## 3.1. Create a Pot



The creator should be able to:



\- Connect a Freighter wallet.

\- Give the pot a custom name.

\- Set a fixed contribution amount in XLM.

\- Set the configured number or limit of members.

\- Review the payout order.

\- Review the configuration before confirming pot creation.

\- Receive a Pot ID and shareable invitation link after successful creation.



\*\*Custom pot names:\*\* Approved by the user.



\*\*Pot ID format:\*\* APPROVED: \`POT-XXXXXXXX\`, using eight uppercase Crockford Base32 characters. \`GT-DEMO-01\` remains demo data only.



The creator is included in the configured membership and is the first member.



\## 3.2. Join a Pot



A member should be able to:



1\. Open an invitation link or enter a Pot ID.

2\. Review the pot details before joining.

3\. Connect their wallet.

4\. Confirm participation.

5\. See their position in the sequential joining-order payout queue.



A valid invitation must not automatically join a user or start a transaction. The user must review and confirm.



\## 3.3. Membership and activation



\- All configured members must join before the first round can begin.

\- The creator or current curator controls activation of the first round.

\- Once the savings cycle is activated, membership and payout order are locked.

\- The creator is first in the payout order.

\- Other members follow in the order they join.



\*\*Potential configuration ambiguity:\*\* The original specification described setting a \*\*maximum\*\* number of members, while later discussions treated the configured member count as the number of members required before activation. The exact contract and product definition—whether that number is strictly a capacity or also the required group size—still needs technical confirmation. Do not silently assume otherwise.



The original specification suggested \*\*4–6 members\*\* as a recommended MVP size, but no exact minimum, maximum or selectable values were finalized.



\## 3.4. Contributions



\- The contribution amount is fixed for the pot.

\- Each member contributes the same amount during each round.

\- Contributions are made manually through the connected wallet.

\- Members can see who has paid and who is pending.

\- No automatic recurring payments are included.

\- No contribution deadlines or calendar schedule are defined.

\- No late-payment penalties are included.



\## 3.5. Payout order and rounds



Final decisions:



\- Payout order is sequential.

\- The creator receives the first payout.

\- Other payout positions follow the order in which members join.

\- Members contribute in each round, including after receiving an earlier payout.

\- A payout is eligible only once all required members have contributed in the active round.

\- A permissionless payout call is available after every required contribution is confirmed.

\- The recipient is determined by the defined order; the creator should not be able to choose a different recipient for an eligible payout.

\- After a successful payout, the creator can start the next round.

\- The cycle completes after each member has received one payout.



This historical proposal was superseded by the later decisions for permissionless payout execution after full funding.



\## 3.6. Creator permissions



Planned creator actions:



\- Start the first round once all configured members have joined.

\- Initiate an eligible payout once all required contributions have been received.

\- Start the next round after a completed payout, if the cycle is not complete.

\- Share the pot’s invitation link and Pot ID.



The contract must enforce the recipient and payout eligibility rules. The actual authorization and state transitions require verification against the deployed Soroban contract.



\## 3.7. Supported asset and network



\- \*\*MVP asset:\*\* XLM only.

\- \*\*USDC:\*\* Excluded from MVP; do not imply support.

\- \*\*Network:\*\* Stellar Testnet.

\- \*\*Wallet:\*\* Freighter is the intended wallet; actual integration and mobile support remain to be verified.

\- Testnet assets have no real monetary value.



\## 3.8. Intentionally excluded MVP features



\- Late-payment penalties.

\- Interest or yield.

\- Variable contribution amounts.

\- Complex governance or voting.

\- Multi-token support.

\- USDC support.

\- Native iOS or Android app.

\- Advanced notifications.

\- Automatic recurring contributions.

\- Contribution deadlines and schedules.

\- Automatic payout execution inside the contribution transaction; separate permissionless payout after full funding is approved.

\- Unverified social or partnership features.



\*\*Responsive web design for mobile is included.\*\* This does not mean a native mobile application is included.



\---



\# SECTION 04 — FINAL PRODUCT CONFIGURATION



\| Configuration | Final direction | Status | Website implication |

\|---|---|---|---|

\| Brand | GTpot — Group Trust Pot | CONFIRMED | Use consistent brand spelling |

\| Domain | \`grouptrustpot.xyz\` | CONFIRMED | Use as the planned canonical domain |

\| Asset | XLM only | APPROVED | No USDC or asset selector in MVP |

\| Network | Stellar Testnet | CONFIRMED | Show discreetly in footer and clearly in app transaction contexts |

\| Wallet | Freighter | CONFIRMED direction | Verify actual desktop/mobile support |

\| Pot name | Custom name supported | APPROVED | Include a pot name field |

\| Unique ID | Generated Pot ID | APPROVED: `POT-XXXXXXXX` | Display and enable copying |

\| Contribution amount | Fixed per pot | CONFIRMED | Explain in creation and review flows |

\| Rounds | Manually managed | APPROVED | No recurrence, deadlines or scheduler |

\| Payout order | Sequential joining order | APPROVED | Display before participation |

\| Creator’s position | First payout recipient | APPROVED | Explain before activation |

\| Joining order | Members after creator follow join order | APPROVED | Display payout positions |

\| Membership readiness | All configured members must join before activation | APPROVED by delegated recommendation | Show waiting/ready states |

\| Membership after activation | Locked | APPROVED by delegated recommendation | Explain before the creator starts the first round |

\| First-round activation | Creator or curator-controlled | APPROVED | Only show action when eligible |

\| Payout eligibility | All required round contributions received | CONFIRMED | Disable payout otherwise and explain why |

\| Payout initiation | Permissionless after full funding | APPROVED | Separate payout transaction; caller derives no recipient or amount |

\| Recipient selection | Determined by order | CONFIRMED direction | Contract must enforce |

\| Next-round start | Creator or curator-controlled after payout | APPROVED | Show action only when applicable |

\| Cycle completion | Each member has received one payout | CONFIRMED | Display Completed status |

\| Member count limits | Initial recommendation 4–6; actual limits unresolved | UNKNOWN / REQUIRES CONFIRMATION | Read actual supported limits from implementation |

\| Member-count semantics | Capacity vs required number for activation unresolved | REQUIRES CONFIRMATION | Do not finalize validation copy until clarified |

\| Pot cancellation/refunds | Not defined | UNKNOWN | Do not promise cancellation or refund |

\| Withdrawals | Not defined for MVP | UNKNOWN | Do not promise withdrawals |

\| Exact XLM precision and limits | Not specified | UNKNOWN | Match actual contract validation |

\| Actual Pot ID format | `POT-XXXXXXXX` with Crockford Base32 | APPROVED | Treat sample IDs as DEMO; never use a demo ID as a production format |



\---



\# SECTION 05 — WEBSITE STRUCTURE AND NAVIGATION



\## 5.1. Primary navigation



Final desktop navigation order:



\*\*Home | Pots | Learn | More | Connect Wallet | Create Pot | Profile Icon (conditional)\*\*



The GTpot logo/wordmark appears at the left of the header.



\### Header behavior



\- \*\*Home:\*\* Main public landing page.

\- \*\*Pots:\*\* Personalized pots area; prompt to connect a wallet when disconnected.

\- \*\*Learn:\*\* Educational content.

\- \*\*More:\*\* Dropdown containing:

  - About GTpot.

  - How It Works.

  - FAQ.

  - Documentation / Resources.

  - Contact / Support.

\- \*\*Connect Wallet:\*\* Transparent, outlined capsule button.

\- \*\*Create Pot:\*\* Separate, prominent capsule button.

\- \*\*Profile icon:\*\* Visible only after a wallet is successfully connected. Its dropdown contains a shortened wallet identifier and Disconnect Wallet.



When disconnected, the profile icon and dropdown are hidden. All controls must be functional, not decorative.



Selecting Create Pot while disconnected should initiate wallet connection and then continue into the creation flow without requiring the user to restart unnecessarily.



\### Mobile navigation



Use a mobile navigation menu rather than shrinking the desktop menu. Preserve the brand, prominent Create Pot action, conditional profile access and access to the full navigation. The exact compact arrangement is a design implementation decision.



\## 5.2. Planned route structure



These routes were proposed during planning and are not confirmation of deployed pages:



\| Page / destination | Planned route |

\|---|---|

\| Home | \`/\` |

\| My Pots | \`/pots\` |

\| Create Pot | \`/pots/create\` |

\| Join Pot | \`/pots/join\` |

\| Individual Pot | \`/pots/{potId}\` |

\| Learn | \`/learn\` |

\| About GTpot | \`/learn#about\` |

\| How It Works | \`/learn#how-it-works\` |

\| Contributions | \`/learn#contributions\` |

\| Payouts | \`/learn#payouts\` |

\| Stellar and Freighter | \`/learn#stellar-and-freighter\` |

\| Testnet information | \`/learn#testnet\` |

\| FAQ | \`/learn#faq\` |

\| Resources | \`/learn#resources\` |

\| Contact / Support | \`/learn#support\` |

\| Terms | \`/terms\` |

\| Privacy | \`/privacy\` |



Learn can be a single structured educational page with anchors to keep the MVP compact. Terms and Privacy destinations remain subject to legal review.



\## 5.3. Invitation URL structure



Proposed format:



\`https\://grouptrustpot.xyz/pots/join?potId={potId}\`



This is a \*\*RECOMMENDED route pattern\*\*, not a live link. The application should generate invitation links using the configured domain and actual Pot ID.



\## 5.4. Public GitHub link restriction



\- Do not put a GitHub link in the public website header, navigation, footer, or resources links.

\- A public repository remains required for hackathon submission and development.

\- Provide repository, contract and testing information in the project README and submission materials, not as a GTpot marketing link.



\---



\# SECTION 06 — COMPLETE HOMEPAGE CONTENT



\## 6.1. Header



\*\*Visual:\*\* Dark, minimal header consistent with the supplied reference.



\- GTpot wordmark.

\- Home.

\- Pots.

\- Learn.

\- More dropdown.

\- Connect Wallet, outlined capsule.

\- Create Pot, prominent capsule.

\- Profile icon only when connected.



\*\*Status:\*\* Navigation structure and behavior APPROVED. Logo asset PENDING.



\## 6.2. Hero



\### Approved headline



\> \*\*A better way to save together.\*\*



Preferred desktop line breaks:



\> A better way  

\> to save together.



\### Approved supporting description



\> \*\*Group savings, made simple and accessible with GTpot. Powered by Stellar.\*\*



This is brand-first with product and technology attribution. Do not add a Testnet badge or prominent network indicator to the marketing hero.



\### Approved calls to action



\- \*\*＋ Create Pot\*\* — primary; solid electric-blue capsule, plus icon.

\- \*\*Join Pot\*\* — secondary; subtle outlined capsule.



Selecting Join Pot focuses the invitation input below rather than opening a duplicate input modal.



\### Approved command-style invitation input



Visible text:



\> \`› Enter Pot ID or invitation link\`



Requirements:



\- Functional Pot ID or invitation link input.

\- Clipboard icon supports an explicit paste action where browser permissions allow.

\- The command prompt symbol is a separate visual element, not part of the editable input.

\- Submission arrow and keyboard submission.

\- Subtle electric-blue cursor/focus treatment.

\- No typing animation, rotating messages or auto-join.

\- On mobile, adapt to screen width and focus the field when Join Pot is selected.

\- A valid pot should be reviewed before the user joins.



\### Hero visual notes



Centered, large headline; supporting line; two capsule actions; command-style input below them. Use original GTpot artwork, not Base graphics. Decorative graphics must not compete with the text.



\*\*Copy status:\*\* Headline, supporting description, CTA labels and input text APPROVED. Interaction details APPROVED in planning. Graphic assets PENDING.



\## 6.3. Core benefits cards



There is \*\*no separate section heading\*\*. Three clickable cards follow the hero.



\| Card heading | Exact description | Icon and link |

\|---|---|---|

\| \*\*Transparent contributions\*\* | “Track every contribution and see who has paid, all in one place.” | Minimal electric-blue line icon; links to \`/learn#contributions\` |

\| \*\*Rotating payouts\*\* | “Once everyone has contributed, the full pot goes to the next member in the rotation.” | Minimal electric-blue payout-rotation icon; links to \`/learn#payouts\` |

\| \*\*Low-cost transactions\*\* | “Make contributions and receive payouts with low transaction fees on Stellar.” | Minimal electric-blue transfer icon; links to \`/learn#stellar\` |



Requirements:



\- Three-column layout on desktop; stack on mobile.

\- Thin, subtle borders.

\- Entire card clickable.

\- Small upper-right directional arrow.

\- No numerical statistics.

\- No partner logos or unverifiable claims.

\- Simple original line icons; no filled icon containers.



The user selected these descriptions from the options offered. \*\*Their wording is APPROVED.\*\*



\## 6.4. How It Works introduction



\### Section label



\> \*\*How it works\*\*



\### Approved heading



\> \*\*Group savings made simple, one turn at a time.\*\*



\### User-selected supporting copy and editorial version



The user supplied:



\> Create a pot, invite members and contribute a fixed amount each round. full pooled amount paid to one member at a time, and the cycle continues until everyone has received their payout.



A grammar-normalized version was subsequently used in the working content:



\> Create a pot, invite members, and contribute a fixed amount each round. The full pooled amount is paid to one member at a time, and the cycle continues until everyone has received their payout.



Use the corrected version for a polished website, while preserving the user’s original wording in project history if exact provenance matters.



\### Supporting points



\- Fixed contributions.

\- Defined payout order.

\- On-chain records.



\### Section CTA



\> \*\*Learn More ›\*\*



Link to \`/learn#how-it-works\`.



\## 6.5. Interactive four-step product demonstration



A step is selected by the visitor; the associated demo interface updates. It requires no wallet connection and creates no blockchain transactions.



\### Demonstration heading and description — RECOMMENDED



\> \*\*Get started with GTpot\*\*  

\> Explore the process of creating a pot, making contributions, and receiving payouts.



\### Steps



1\. \*\*Create a pot\*\*  

   “Set the contribution amount, choose your asset, and define the number of members and payout order.”



2\. \*\*Invite members\*\*  

   “Share your Pot ID or invitation link with the people joining your savings circle.”



3\. \*\*Make contributions\*\*  

   “Each member contributes the agreed amount for the current round. Track payments and monitor the pot balance.”



4\. \*\*Receive payouts\*\*  

   “Once all contributions are received, the creator can initiate the payout to the next member in the rotation.”



These descriptions are \*\*RECOMMENDED draft copy\*\*, not explicitly approved user wording.



\### Illustrative preview data — DEMO



\- Pot name: Circle One.

\- Pot ID: GT-DEMO-01.

\- Asset: XLM.

\- Contribution: 10 XLM.

\- Members: 5.

\- Rounds: 5.

\- Expected gross pot per round: 50 XLM.

\- Sequential payout order:

  1. Alex — creator.

  2. Jordan.

  3. Taylor.

  4. Morgan.

  5. Casey.



For a contribution preview:



\- Round 1 of 5.

\- Balance: 40 / 50 XLM.

\- Four of five members have contributed.

\- Alex, Jordan, Taylor and Morgan: Paid.

\- Casey: Pending.

\- Next recipient: Alex.



For the payout preview:



\- Payout completed.

\- Amount: 50 XLM.

\- Recipient: Alex.

\- Next round: 2 of 5.

\- Next recipient: Jordan.



These are fictional examples, not live users, pot records or on-chain activity. The demo must be labelled or otherwise clearly presented as an illustrative product preview. Do not include active-looking controls unless they operate within the preview.



\## 6.6. Illustrated capabilities section



The decision to retain an illustrated product-capabilities section was approved. Specific copy below is \*\*RECOMMENDED\*\*.



\### Proposed heading



\> \*\*Everything you need to manage your savings circle.\*\*



\### CTA



\> \*\*Explore GTpot ›\*\*



Proposed destination: \`/learn\`.



\### Capabilities and descriptions



\*\*Flexible pot setup\*\*  

“Choose a fixed contribution amount, set your member limit, and establish a payout order that works for your group.”



\*\*Contribution tracking\*\*  

“Monitor your pot balance, review individual contributions, and identify outstanding payments throughout each round.”



\*\*Defined payout order\*\*  

“See who's next to receive the pot and follow the payout rotation from the first round to the last.”



\*\*On-chain records\*\*  

“Review previous contributions and payouts through transaction records stored on Stellar.”



\### Original illustration concepts



1\. Configurable pot with connected member nodes.

2\. Member contribution dashboard with paid/pending indicators.

3\. Circular payout sequence with the next recipient highlighted.

4\. Connected on-chain transaction records.



Do not copy the reference’s illustrations or branded assets.



\## 6.7. Homepage FAQ



The homepage FAQ copy below was drafted from the product specification and is \*\*RECOMMENDED\*\*, not separately approved verbatim.



\### What is GTpot?



\> GTpot is a rotating savings platform built on Stellar. Members contribute a fixed amount each round and take turns receiving the full pooled amount until everyone has received their payout.



\### How do I create or join a pot?



\> Connect your Freighter wallet to create a pot and configure its contribution amount, member limit, and payout order. To join an existing pot, enter the Pot ID or invitation link shared by its creator.



\### How are payouts determined?



\> Each pot follows a defined payout order. Once every member has contributed for the current round, the payout becomes available for the next eligible recipient.



\### What happens if a member doesn't contribute?



\> The round remains incomplete, and the payout cannot proceed until all required contributions are received. Members can monitor outstanding payments through the pot dashboard.  

\> GTpot cannot guarantee future contributions, so members should participate with people they trust.



\### Does GTpot offer interest or investment returns?



\> No. GTpot is designed for rotating group savings. Contributions are pooled and distributed among members according to the established payout order. GTpot does not generate interest or investment returns.



\### Why is GTpot built on Stellar?



\> Stellar provides low transaction fees and transparent transaction records. GTpot uses these capabilities to manage contributions and payouts, helping members follow their savings activity throughout each cycle.



FAQ CTA:



\> \*\*View All FAQs ›\*\*



Link to \`/learn#faq\`.



\## 6.8. Final CTA



The official tagline is approved; its use as the final CTA headline and the supporting text below are recommendations.



\### Proposed headline



\> \*\*Pot in. Pay out.\*\*



\### Proposed description



\> Create a savings pot of your own or join an existing circle. Start saving together with GTpot.



\### Actions



\- \*\*＋ Create Pot\*\* — primary.

\- \*\*Join Pot\*\* — secondary.



\### Visual



Full-width electric-blue section with original GTpot artwork. On the blue background, use a contrasting white primary button and a subtle outlined secondary button. Do not use Base’s artwork.



\## 6.9. Footer



See Section 10. The footer should include brand description, useful navigation, resources, social icons, Terms, Privacy and discreet Stellar Testnet information. No public GitHub link.



\---



\# SECTION 07 — APPLICATION PAGE CONTENT



Content in this section was drafted in planning and should be checked against the actual implementation before publication. Anything based on invented example data is \*\*DEMO\*\*.



\## 7.1. My Pots — \`/pots\`



\### Heading and description



\> \*\*My Pots\*\*  

\> Manage your savings pots, track contributions, and follow upcoming payouts.



Page actions:



\- \*\*＋ Create Pot\*\*

\- \*\*Join Pot\*\*



Show a subtle \*\*Stellar Testnet\*\* indicator in the application, not a prominent marketing header.



\### Wallet disconnected state



\> \*\*Connect your wallet\*\*  

\> Connect your Freighter wallet to access your pots, manage contributions, and view your payout history.



Button: \*\*Connect Wallet\*\*  

Optional link: \*\*Learn about Freighter ›\*\*. Destination requires verification.



\### Empty states



\*\*No pots yet\*\*



\> Create your first savings pot or join an existing one using a Pot ID or invitation link.



Actions: \*\*＋ Create Pot\*\* / \*\*Join Pot\*\*



\*\*No active pots\*\*



\> Your active savings pots will appear here once a savings cycle begins.



\*\*No completed pots\*\*



\> Pots that have completed their full payout cycle will appear here.



\### Tabs



\- All Pots.

\- Active.

\- Completed.



Pots awaiting members or activation should remain visible in All Pots with their current state.



\### Pot card data — DYNAMIC



\- \`{potName}\`

\- \`{potStatus}\`

\- \`Round {currentRound} of {totalRounds}\`

\- \`{joinedMembers} of {memberLimit} members\`

\- \`{contributionAmount} XLM per round\`

\- \`{currentBalance} XLM\`

\- \`{recipientIdentifier}\`

\- Creator / Member

\- \*\*View Pot\*\*



Illustrative card:



\`\`\`text

Circle One                                      Active

Round 1 of 5

40 / 50 XLM

4 of 5 contributions received

Contribution                         10 XLM

Next recipient                       Alex

View Pot

\`\`\`



All names and values above are \*\*DEMO\*\*.



\## 7.2. Create Pot — \`/pots/create\`



\### Heading and description



\> \*\*Create a pot\*\*  

\> Set up your savings circle, define the contribution amount, and invite your members.



\### Form



\| Label | Placeholder or value | Helper content |

\|---|---|---|

\| Pot name | Enter pot name | Choose a name that helps members identify your pot. |

\| Contribution amount | Enter amount | The fixed amount each member contributes per round. |

\| Asset | XLM | Contributions and payouts are made in XLM. |

\| Number of members | Select member limit | Includes you as the pot creator. |

\| Payout order | Joining order | Members receive payouts in the order they join. |



The XLM and joining-order options are not configurable selectors in the MVP; display them as information or fixed choices.



\### Configuration notice



\> \*\*How your pot works\*\*

\>

\> - You are the first member and first payout recipient.

\> - Other members receive payouts in the order they join.

\> - All configured members must join before the first round begins.

\> - Each member contributes the same amount every round.

\> - The payout order is fixed once the savings cycle begins.

\> - You initiate eligible payouts and start subsequent rounds.



\### Calculated summary — DYNAMIC



\- Contribution per member: \`{amount}\` XLM.

\- Total members: \`{memberCount}\`.

\- Total rounds: \`{memberCount}\`.

\- Expected payout per round: \`{amount × memberCount}\` XLM.

\- Total contribution per member: \`{amount × memberCount}\` XLM.



Helper:



\> Calculations exclude applicable network fees.



The calculated values and all rounding/precision must match the contract implementation. The member-count configuration semantics remain unresolved.



\### Form actions



\- Cancel.

\- Review Pot.

\- Confirm & Create Pot.



\### Review and Testnet notice



\> \*\*Review your pot\*\*  

\> Confirm your pot details before creating it on Stellar.



\> \*\*You're using Stellar Testnet. Test assets have no real monetary value.\*\*



\### Success state



\> \*\*Your pot has been created.\*\*  

\> Share your Pot ID or invitation link with the people you'd like to join.



Actions:



\- Copy Pot ID.

\- Copy Invitation Link.

\- View Pot.



Additional notice:



\> Share your invitation only with the people you intend to join your savings circle.



\## 7.3. Join Pot — \`/pots/join\`



\### Page copy



\> \*\*Join a pot\*\*  

\> Enter a Pot ID or invitation link to review the savings pot before joining.



Input placeholder: \*\*Enter Pot ID or invitation link\*\*  

Action: \*\*View Pot\*\*



\### Review state



\> \*\*Review pot details\*\*  

\> Check the contribution amount, member limit, and payout order before confirming your participation.



Show:



\- Pot name.

\- Pot creator.

\- Pot ID.

\- Contribution amount.

\- Total members.

\- Available positions.

\- Expected payout.

\- Proposed payout position.

\- Total rounds.

\- Network.



All values are DYNAMIC and must be retrieved from the real pot.



\### Participation notice



\> \*\*Before you join\*\*  

\> Joining a pot means committing to the agreed contribution for every round, including rounds after you receive your payout.

\>

\> Payouts depend on all members contributing. Only participate with people you trust.



Actions:



\- Cancel.

\- Connect Wallet.

\- Confirm & Join Pot.



\### Success state



\> \*\*You've joined the pot.\*\*  

\> View your pot dashboard to follow member activity, contributions, and upcoming payouts.



Action: \*\*View Pot\*\*



\## 7.4. Individual Pot dashboard — \`/pots/{potId}\`



\### Planned content areas



\- Pot Overview.

\- Round Progress.

\- Members.

\- Payout Order.

\- Transaction History.

\- Creator/Admin Controls.



\### Labels



\- Pot Balance.

\- Current Round.

\- Contribution Amount.

\- Members.

\- Contributions Received.

\- Pending Contributions.

\- Next Recipient.

\- Expected Payout.

\- Your Payout Position.

\- Your Contribution Status.

\- Pot ID.

\- Invitation Link.

\- Network.



\### Pot statuses and descriptions



\| Status | Text |

\|---|---|

\| Awaiting members | Waiting for all members to join before the savings cycle can begin. |

\| Ready to start | All members have joined. The creator can start the first round. |

\| Round active | Contributions are open for the current round. |

\| Awaiting contributions | All required contributions must be received before payout. |

\| Ready for payout | Every member has contributed. The creator can initiate the payout. |

\| Round completed | The payout has been completed. The creator can start the next round. |

\| Completed | Every member has received their payout. This savings cycle is complete. |



\### Member table



Possible columns:



\- Member.

\- Role.

\- Contribution.

\- Payment Status.

\- Payout Position.

\- Payout Status.



Status labels:



\- Paid.

\- Pending.

\- Received.

\- Upcoming.

\- Next recipient.



Unless a profile system is implemented, identify other users by shortened wallet addresses rather than invented personal names.



\### Creator controls



\- Invite Members.

\- Copy Invitation Link.

\- Start First Round.

\- Execute Payout.

\- Start Next Round.

\- View Transaction.



Controls must be limited to the authorized creator and must appear only when the relevant contract conditions are met.



\---



\# SECTION 08 — CONTRIBUTION AND PAYOUT FLOWS



\## 8.1. Create Pot user flow



1\. User connects Freighter.

2\. User enters pot name and fixed XLM contribution amount.

3\. User selects the supported configured member limit.

4\. User reviews sequential joining order and the creator’s first position.

5\. Application shows the calculated expected gross payout.

6\. User sees the Testnet notice.

7\. User confirms the creation transaction in the wallet.

8\. Application reports the outcome and supplies the generated Pot ID/invitation link.

9\. Pot waits for all configured members.

10\. Creator starts the first round when eligible.



\## 8.2. Join and contribute flow



1\. Member opens invitation or enters Pot ID.

2\. Application displays pot details.

3\. Member connects a wallet.

4\. Member reviews the contribution amount, membership requirements, payout position and Testnet status.

5\. Member confirms joining.

6\. The application assigns/display the sequential position.

7\. When the creator activates a round, the member submits the fixed XLM contribution.

8\. The application displays Paid/Pending status and updated balance.



\## 8.3. Contribution review



Recommended review copy:



\> \*\*Make a contribution\*\*  

\> Confirm your contribution for the current round.



Show:



\- Pot: \`{potName}\`.

\- Round: \`{currentRound}\` of \`{totalRounds}\`.

\- Contribution: \`{amount}\` XLM.

\- Estimated network fee: \`{estimatedFee}\` XLM, only if actually available and calculated.

\- Network: Stellar Testnet.



Actions: \*\*Confirm Contribution\*\* / \*\*Cancel\*\*.



Do not invent a fee amount or imply that a fee is zero.



\## 8.4. Contribution wallet and processing states



\- “Waiting for wallet confirmation…”

\- “Submitting your contribution…”

\- “Confirming your transaction…”



On success:



\> \*\*Contribution confirmed.\*\*  

\> Your contribution has been recorded for this round.



Actions: \*\*View Transaction\*\* / \*\*Back to Pot\*\*.



Other states:



\- Already paid: “You've already contributed to this round.”

\- Insufficient balance: “You don't have enough XLM to cover this contribution and the applicable network fee.”

\- Failure: “The transaction could not be completed. Review your wallet and try again.”



Every state must reflect actual wallet and network outcomes.



\## 8.5. Payout eligibility and confirmation



A payout is eligible only when all required contributions for the round have been received. Any permitted caller can execute it. The contract determines recipient and amount.



Review heading:



\> \*\*Review payout\*\*  

\> All members have contributed. Review the payout details before continuing.



Show:



\- Pot.

\- Recipient.

\- Round.

\- Contributions received/required.

\- Payout amount in XLM.

\- Stellar Testnet.



Notice:



\> The recipient is determined by the pot's payout order and cannot be changed for this payout.



Action: \*\*Confirm Payout\*\*.



\## 8.6. Payout processing and completion



Processing: \*\*Processing the payout…\*\*



On success:



\> \*\*Payout completed.\*\*  

\> The full pot has been transferred to the recipient for this round.



Actions: \*\*View Transaction\*\*, \*\*Start Next Round\*\* when appropriate, \*\*Back to Pot\*\*.



After the final payout:



\> \*\*Savings cycle completed.\*\*  

\> Every member has received their payout. This pot is now complete.



Actions: \*\*View History\*\*, \*\*My Pots\*\*, \*\*Create Pot\*\*.



\## 8.7. Round activation and progression



\- Creator starts the first round after all configured members have joined.

\- Members contribute manually; there is no automatic recurring collection.

\- After an eligible payout is completed, creator starts the next round if another round remains.

\- Once every member has received a payout, the cycle is complete.

\- Missing contributions stall the current payout; no late fee, automatic default, or guarantee is defined.



\---



\# SECTION 09 — LEARN AND EDUCATIONAL CONTENT



The following Learn and About copy was drafted during planning. Unless separately confirmed by the user, mark it \*\*RECOMMENDED\*\*, not verbatim-approved.



\## 9.1. Learn page



\*\*Route:\*\* \`/learn\`



\### Page introduction



\> \*\*Learn how GTpot works\*\*  

\> Understand group savings, follow contributions and payouts, and review what to know before joining a pot.



Suggested page sections:



\- Overview.

\- How It Works.

\- Create a Pot.

\- Join a Pot.

\- Contributions.

\- Payouts.

\- Stellar & Freighter.

\- Safety.



\### What is GTpot?



\> \*\*Group savings, made simple.\*\*

\>

\> GTpot is a rotating savings platform built on Stellar. Members of a pot contribute a fixed amount during each round. Once everyone has contributed, the pot’s creator can initiate a payout to the next person in the agreed order.

\>

\> The cycle continues until every member has received a payout. GTpot helps members see the pot’s configuration, contribution status and payout progress in one place.

\>

\> \*\*GTpot does not offer interest or investment returns.\*\*



\### How rotating savings works



\> \*\*One shared pot. One payout at a time.\*\*

\>

\> A savings circle brings people together to contribute an agreed amount over a series of rounds. During each round, every member contributes. The collected amount is then paid to one member according to the pot’s payout order.



Illustrative example, \*\*DEMO\*\*:



\- Five members.

\- 10 XLM contribution per member per round.

\- 50 XLM gross amount per round.

\- Five rounds.

\- Creator first; other members follow joining order.



Each member contributes 10 XLM during each of five rounds and receives one 50 XLM payout. This is an explanation of the rotation—not an investment, yield or financial return. Network fees may apply.



\> \*\*The timing of a member’s payout depends on their position in the payout order.\*\* Members who receive an earlier payout still need to contribute in subsequent rounds.



\### Create a pot



\> \*\*Set up your savings circle\*\*

\>

\> 1. Connect your Freighter wallet.  

\> 2. Give the pot a name.  

\> 3. Set the fixed contribution amount in XLM.  

\> 4. Select the supported member limit.  

\> 5. Review the payout order.  

\> 6. Confirm the pot creation.  

\> 7. Share the Pot ID or invitation link with your members.

\>

\> The pot creator is the first member and first recipient in the payout order. Other members follow in the order they join. The configured membership must be complete before the creator can start the first round.



The actual member limits need confirmation against implementation.



\### Join a pot



\> \*\*Review before you join\*\*

\>

\> 1. Open the invitation link or enter the Pot ID.  

\> 2. Review the pot name, contribution amount, member limit and payout order.  

\> 3. Connect your Freighter wallet.  

\> 4. Confirm that you want to join.

\>

\> Before joining, make sure you understand the contribution commitment. Members are expected to contribute during every round, including rounds after they have received their payout.



\### Make contributions



\> \*\*Contribute to the active round\*\*

\>

\> Each pot uses a fixed XLM contribution amount. When a round is active, members can check their payment status and submit their contribution through their connected wallet.

\>

\> The dashboard displays the round, contribution amount, pot balance and member statuses. Transaction confirmation is subject to the wallet and Stellar network.

\>

\> \*\*Important:\*\* XLM and other network fees may be required to submit a transaction. Review the details presented by your wallet before confirming.



\### Receive payouts



\> \*\*A defined order, one recipient at a time\*\*

\>

\> A payout becomes eligible when all required contributions for the active round have been received. The pot creator can then initiate the payout.

\>

\> The recipient is determined by the pot’s payout order: the creator first, followed by members in the order they joined. The creator cannot select a different recipient for an eligible payout.

\>

\> After a payout, the creator starts the next round. The cycle is complete once every member has received one payout.



\### Stellar and Freighter



\> GTpot uses Stellar as its blockchain network. The application is intended to use Stellar smart contracts to manage pot information and the rules for contributions and payouts, subject to the actual deployed contract’s capabilities.

\>

\> Freighter is the intended wallet for connecting an account and approving transactions. GTpot should never ask for a wallet recovery phrase or private key.



Wallet safety guidance:



\- Check the asset and amount.

\- Review the transaction in your wallet.

\- Confirm the network shown in the application.

\- Never share recovery phrases or private keys.



\### Testnet notice



\> \*\*GTpot currently operates on Stellar Testnet. Testnet assets have no real monetary value. Do not send real assets to the testnet application.\*\*



\### Before joining a pot



\- Review the contribution amount, member limit and payout order.

\- Make sure you can contribute during every round.

\- Only join a group whose members you trust.

\- A missing contribution can prevent a round’s payout from proceeding.

\- The MVP does not include late-payment penalties.

\- On-chain records do not guarantee that every member will contribute.

\- Confirm wallet transaction details before approving.

\- Testnet assets have no real monetary value.



\## 9.2. About GTpot



\*\*Route:\*\* \`/learn#about\` in the proposed structure.



\> \*\*Group savings, made simple and accessible.\*\*

\>

\> GTpot is a digital rotating savings platform designed to help groups organize contributions and follow payouts in one place.

\>

\> Members create or join a pot, contribute a fixed amount during each round and take turns receiving the pooled amount. The payout order is visible to the group, and the application displays contribution and payout activity as the savings cycle progresses.

\>

\> GTpot is built on Stellar. Its aim is to make the process of saving together clear and accessible without requiring members to manage the group’s records manually.



Proposed principles:



\- \*\*Clarity:\*\* Members should be able to review the configuration before participating.

\- \*\*Visibility:\*\* Contribution status and payout progress should be easy to understand.

\- \*\*Accessibility:\*\* People should be able to follow the process without advanced blockchain knowledge.

\- \*\*Honest communication:\*\* Explain limitations, transaction requirements and network environment.



Proposed “What GTpot is—and is not” copy:



\> GTpot is a tool for organizing rotating group savings. It is not an investment product, does not offer interest and does not guarantee that every member will make future contributions. A transparent record can help a group see what has happened; it cannot guarantee what every member will do next.



Proposed Stellar statement:



\> GTpot uses Stellar to support its planned on-chain functionality. The current hackathon deployment operates on Stellar Testnet and uses test assets with no real monetary value.



Tagline: \*\*Pot in. Pay out.\*\*



\## 9.3. Extended FAQ



This wording is \*\*RECOMMENDED\*\* unless the product team explicitly approves it.



\*\*What is a Pot?\*\*  

A Pot is a savings group in GTpot. Its members contribute a fixed amount each round and take turns receiving the pooled amount.



\*\*How is the payout order decided?\*\*  

The creator is first in the order. Other members follow in the order they join. The order should be reviewed before the savings cycle begins.



\*\*Who receives the first payout?\*\*  

The pot creator is the first recipient. Subsequent payouts go to members in their joining order.



\*\*Does GTpot make payouts automatically?\*\*  

No. In the MVP, any permitted caller can execute payout once all required contributions for the round have been received. The contract determines the recipient and amount.



\*\*What happens if a member does not contribute?\*\*  

The round remains incomplete, and the payout cannot proceed until all required contributions are received. The MVP does not include late-payment penalties or a mechanism that guarantees future contributions.



\*\*Do I still contribute after receiving my payout?\*\*  

Yes. Members are expected to contribute during every round of the cycle, including rounds after they receive their payout.



\*\*Are contributions automatic?\*\*  

No. The MVP uses manually managed rounds. Members submit contributions through their wallets for each active round.



\*\*Does GTpot offer interest or returns?\*\*  

No. GTpot does not generate interest or offer investment returns. It organizes pooled contributions and their distribution according to the payout order.



\*\*Which asset does the MVP support?\*\*  

The MVP is intended to support XLM only. USDC and other assets are outside the current scope.



\*\*Which network is GTpot using?\*\*  

The current hackathon deployment is on Stellar Testnet. Testnet assets have no real monetary value. Do not send real assets to the Testnet application.



\*\*Do I need Freighter?\*\*  

A supported wallet connection is needed to create a pot, join one or submit transactions. Freighter is the intended wallet for the MVP; supported environments need verification.



\*\*Are there transaction fees?\*\*  

Stellar transactions may require network fees. Review fee and transaction details presented by the application and wallet before confirming.



\*\*Can I change a pot after it begins?\*\*  

The MVP is designed to lock membership and payout order once the savings cycle is activated. Review the configuration before the creator starts the first round. Controls depend on actual implementation.



\*\*Can I withdraw or reverse a contribution?\*\*  

The MVP has no confirmed general withdrawal or refund function. Do not promise one. Confirm the pot details before submitting. A confirmed on-chain transaction may not be reversible by GTpot.



\*\*Is GTpot an investment platform?\*\*  

No. GTpot is a rotating group savings application; it does not provide interest, investment returns or a guaranteed financial outcome.



\*\*Does GTpot guarantee everyone will pay?\*\*  

No. The application may display contribution status and enforce supported payout conditions, but it cannot guarantee that members will make future contributions. A missing contribution can stall a round.



\*\*Does GTpot hold my recovery phrase?\*\*  

GTpot should not request or collect wallet recovery phrases or private keys. Wallet approvals are handled in the wallet interface. Never share recovery phrases or private keys.



\*\*Where can I get help?\*\*  

The planned support address is \`support\@grouptrustpot.xyz\`. The mailbox and community links are pending configuration and must not be presented as active until verified.



\## 9.4. Getting Started



A short onboarding guide is included in the Learn page content above:



1\. Connect wallet.

2\. Create a named pot or open an invitation.

3\. Review contribution, membership and order.

4\. Join or create the pot.

5\. Contribute during active rounds.

6\. Track the round and payout status.



A standalone Getting Started page was \*\*not finalized\*\*. The proposed approach is an anchor/section on \`/learn\`, not necessarily a separate page.



\---



\# SECTION 10 — FOOTER, CONTACT AND SOCIAL CONFIGURATION



\## 10.1. Proposed footer copy



\*\*Brand column\*\*



\> \*\*GTpot\*\*  

\> Group savings, made simple and accessible.  

\> Built on Stellar.



These footer lines are RECOMMENDED; only the brand and Stellar relationship are confirmed.



\*\*Product links\*\*



\- Home.

\- My Pots.

\- Create Pot.

\- Join Pot.



\*\*Learn links\*\*



\- About GTpot.

\- How It Works.

\- Getting Started.

\- FAQ.



\*\*Resources links\*\*



\- Documentation.

\- Contact & Support.



\## 10.2. Support email



Recommended placeholder:



\`support\@grouptrustpot.xyz\`



\- \*\*Status:\*\* PLACEHOLDER / PENDING CONFIGURATION.

\- This was recommended as the appropriate support address instead of a \`noreply@\` address.

\- It must not be presented as monitored until the account is created and tested.

\- Temporary demo copy proposed: “The GTpot support email is being configured and is not yet monitored.”

\- Only activate a \`mailto:\` destination after verification.



\## 10.3. Social links



The user requires these icons in the footer:



\- X.

\- Telegram.

\- Discord.



Keep icons in the design, but do not invent real URLs or handles.



Internal configuration placeholders:



\`\`\`text

SOCIAL_X_URL = unset

SOCIAL_TELEGRAM_URL = unset

SOCIAL_DISCORD_URL = unset

\`\`\`



When a destination is unconfigured:



\- Do not link to an unrelated or broken URL.

\- Keep the icon’s intended visual position.

\- Use a clear accessible status, such as “X profile coming soon.”

\- Replace the placeholder with a verified official link before production.



\## 10.4. Footer bottom row



Proposed:



\- © current year GTpot. All rights reserved.

\- Terms.

\- Privacy.

\- Stellar Testnet.



The copyright year should be dynamic rather than hardcoded as 2026.



\## 10.5. Stellar Testnet visibility



\- No Testnet badge in hero or prominent marketing areas.

\- No Testnet label in the global marketing navigation.

\- Discreet \*\*Stellar Testnet\*\* identification in the footer.

\- Show a clear network notice in wallet-connected application contexts, including My Pots, pot dashboards, create/join flows and transaction confirmations.

\- Explain before transaction confirmation that Testnet assets have no real monetary value.



The Testnet label should be configurable based on deployment environment. Do not imply Mainnet availability.



\## 10.6. GitHub



No public-facing GitHub link in website navigation, homepage, footer or Learn resources. A public repository remains part of the hackathon submission/development package.



\---



\# SECTION 11 — TERMS, PRIVACY AND LEGAL REQUIREMENTS



\## 11.1. Terms page



\*\*Proposed route:\*\* \`/terms\`  

\*\*Status:\*\* LEGAL REVIEW REQUIRED. No final legal text has been completed.



The page must be based on the actual operator, jurisdiction, technology and service. Before publication, determine:



1\. Operator/legal entity and contact details.

2\. User eligibility and acceptance.

3\. Accurate service description.

4\. Current Testnet status and lack of real monetary value for Testnet assets.

5\. Wallet and transaction responsibilities.

6\. Participation, contributions, payout order and creator permissions.

7\. Potential network fees.

8\. Blockchain transaction irreversibility limitations.

9\. No guarantee that every member will contribute.

10\. No investment, interest or yield offering.

11\. Smart-contract, wallet, network and participation risks.

12\. Actual third-party services.

13\. Changes, suspension and termination.

14\. Liability, dispute resolution and governing law, determined with legal advice.

15\. Verified support contact.



Proposed factual notice:



\> GTpot currently operates on Stellar Testnet. Testnet assets have no real monetary value. Do not send real assets to the testnet application.



This is not a substitute for legal terms.



\## 11.2. Privacy page



\*\*Proposed route:\*\* \`/privacy\`  

\*\*Status:\*\* LEGAL REVIEW REQUIRED. No final legal text has been completed.



The notice must match actual implementation and address:



\- Operator/data controller identity and contact.

\- Wallet addresses and pot participation data, if processed.

\- Public blockchain data and its visibility.

\- Wallet connection behavior.

\- Support messages.

\- Hosting or technical logs.

\- Actual analytics, cookies and other tracking, if any.

\- Actual third-party providers.

\- Purpose and legal basis, as applicable.

\- Retention and deletion limits.

\- User rights and jurisdiction-specific requirements.

\- Children/age considerations, as determined with counsel.

\- Security statements that can be substantiated.

\- Active contact details.



GTpot must not claim it can remove or change public blockchain records unless the implementation and network support that claim.



\## 11.3. Cookies



A cookie banner is conditional. Do not add one just because the UI/UX reference contains one. Determine necessity from actual technologies and applicable requirements; if added, its controls and description must be functional.



\## 11.4. Product limitations and disclosures already established



Communicate these points where relevant:



\- GTpot does not guarantee future member contributions.

\- Missing contributions can block an eligible payout.

\- The MVP has no late-payment penalties.

\- The MVP does not offer interest or yield.

\- XLM network fees may apply.

\- Testnet assets have no real monetary value.

\- A public blockchain transaction may not be reversible.

\- Do not send real assets to the Testnet deployment.

\- The user should review wallet transactions before approving.

\- GTpot must never ask for a recovery phrase or private key.



\---



\# SECTION 12 — SEO AND WEBSITE METADATA



The following titles and descriptions were proposed in planning. They are \*\*RECOMMENDED drafts\*\*, not separately approved.



\| Page | Proposed title | Proposed description | Indexing |

\|---|---|---|---|

\| Home | GTpot — Group Savings, Made Simple | Create or join a group savings pot, track contributions and follow rotating payouts. GTpot is powered by Stellar. | Index |

\| Learn | Learn How GTpot Works | Understand rotating group savings, contributions, payouts, Stellar and how to use GTpot. | Index |

\| About | About GTpot — Group Savings on Stellar | Learn about GTpot, a group savings platform designed to make contributions and rotating payouts easier to follow. | Index |

\| FAQ | GTpot Frequently Asked Questions | Find answers about pots, contributions, payout order, wallets and GTpot’s Stellar Testnet deployment. | Index if standalone |

\| Terms | GTpot Terms of Use | Review the terms governing use of GTpot. | Decide after legal review |

\| Privacy | GTpot Privacy Notice | Learn how GTpot processes information in connection with its website and application. | Decide after legal review |

\| My Pots | My Pots — GTpot | Manage your GTpot savings pots. | \`noindex\` recommended |

\| Create Pot | Create a Pot — GTpot | Configure a group savings pot in GTpot. | \`noindex\` recommended |

\| Join Pot | Join a Pot — GTpot | Review a GTpot invitation and join a savings pot. | \`noindex\` recommended |

\| Individual Pot | Pot Dashboard — GTpot | View pot details, contribution status and payout progress. | \`noindex\` recommended |



Other requirements:



\- Canonical domain intended to be \`https\://grouptrustpot.xyz\`.

\- Unique metadata for public pages.

\- Do not expose wallet or private pot details in page metadata or social previews.

\- Do not index private dashboard content.

\- Create an original social sharing image.

\- Use accurate network/environment metadata.



No explicit final keyword list was approved. Search terms such as “group savings,” “rotating savings,” “savings circle” and “Stellar” may be considered during SEO work but remain RECOMMENDED.



\### Open Graph draft



\- Title: \`GTpot — Group Savings, Made Simple\`

\- Description: \`Create a savings pot, invite members, track contributions and follow payouts in turn.\`

\- Image: \`{GTpot_SOCIAL_SHARE_IMAGE}\` — PENDING ASSET DEVELOPMENT.

\- Suggested image alt text: \`GTpot — Pot in. Pay out.\`



\---



\# SECTION 13 — UI MICROCOPY AND APPLICATION STATES



\## 13.1. Invitation input



Approved placeholder:



\> Enter Pot ID or invitation link



The following messages were drafted as recommended microcopy:



\| Situation | Proposed text |

\|---|---|

\| Clipboard tooltip | Paste from clipboard |

\| Submission arrow | View Pot |

\| Empty submission | Enter a Pot ID or invitation link. |

\| Loading | Finding pot… |

\| Clipboard success | Invitation pasted. |

\| Empty clipboard | Your clipboard is empty. |

\| Invalid input | Enter a valid Pot ID or invitation link. |

\| Pot not found | We couldn't find this pot. Check the details and try again. |

\| Invalid invitation | This invitation link is invalid. Request a new link from the pot creator. |

\| Pot full | This pot has reached its member limit. |

\| No longer accepting members | This pot is no longer accepting new members. |

\| Completed pot | This pot has already been completed. |

\| Existing member | You're already a member of this pot. |

\| Clipboard permission denied | Clipboard access is unavailable. Paste your invitation manually. |

\| Retrieval failure | Unable to load this pot. Please try again. |

\| Offline | Check your internet connection and try again. |



Pasting must be explicitly initiated by the user; it must not automatically join a pot or initiate a transaction.



\## 13.2. Create Pot validation



Recommended messages:



\- Missing pot name: “Enter a name for your pot.”

\- Missing contribution amount: “Enter a contribution amount.”

\- Invalid amount: “Enter a valid positive amount in XLM.”

\- Unsupported precision: “Enter an amount supported by Stellar.”

\- Unsupported member limit: “Choose a member limit supported by this pot.”

\- Review: “Review your pot details before creating it.”

\- In progress: “Creating your pot…”

\- Success: “Your pot has been created.”

\- Failure: “Your pot couldn’t be created. Check your wallet and try again.”



Validation rules must match the actual contract and implementation.



\## 13.3. Wallet and network states



\| State | Proposed text |

\|---|---|

\| Disconnected | Connect your wallet to continue. |

\| Connecting | Connecting to Freighter… |

\| Connected | Wallet connected. |

\| Disconnected successfully | Wallet disconnected. |

\| Wallet unavailable | Freighter isn't available in this browser. |

\| Connection cancelled | Wallet connection was cancelled. |

\| Incorrect network | Switch to Stellar Testnet to continue. |

\| Signature required | Confirm this transaction in your wallet. |

\| Signature rejected | Transaction cancelled. |

\| Transaction submission | Your transaction is being processed. |

\| Confirmation delayed | Confirmation is taking longer than expected. Check the transaction status before trying again. |

\| Confirmed | Transaction confirmed. |

\| Failed | The transaction could not be completed. Please try again. |

\| Data retrieval failure | Unable to load your pot information. Please try again. |

\| Offline | Check your internet connection and try again. |



These messages are proposed text and need to be reconciled with the real wallet error types and transaction states.



\## 13.4. Contribution, payout and round states



\| Situation | Proposed text |

\|---|---|

\| Already contributed | You've already contributed to this round. |

\| Insufficient balance | You don't have enough XLM to cover this contribution and the applicable network fee. |

\| Awaiting members | Waiting for all members to join before the savings cycle can begin. |

\| Ready to start | All members have joined. The creator can start the first round. |

\| Round active | Contributions are open for the current round. |

\| Pending member | This member has not yet contributed. |

\| Ready for payout | Every required contribution has been received. |

\| Payout processing | Processing the payout… |

\| Payout complete | The payout has been completed. |

\| Next round | The creator can start the next round. |

\| Completed cycle | Every member has received their payout. This savings cycle is complete. |



Copy messages and statuses must not imply a payout or transaction has succeeded until the application has confirmed it.



\## 13.5. Accessible control labels



Recommended labels:



\- Open navigation menu.

\- Close navigation menu.

\- Open wallet profile menu.

\- Paste from clipboard.

\- Copy Pot ID.

\- Copy invitation link.

\- Dismiss notice.

\- Open X profile.

\- Open Telegram community.

\- Open Discord community.



Unconfigured social links need an availability label instead of a false destination.



\---



\# SECTION 14 — PLACEHOLDERS AND PRODUCTION REQUIREMENTS



\| Item | Current status | Requirement before production |

\|---|---|---|

\| Brand name | CONFIRMED | Use GTpot consistently |

\| Official domain | CONFIRMED | Configure hosting, DNS and HTTPS; actual hosting status UNKNOWN |

\| Support email | PLACEHOLDER: \`support\@grouptrustpot.xyz\` | Create, configure, test and monitor before presenting as active |

\| X profile URL | PENDING CONFIGURATION | Supply verified official URL |

\| Telegram URL | PENDING CONFIGURATION | Supply verified official community URL |

\| Discord URL | PENDING CONFIGURATION | Supply verified official invite URL |

\| GitHub website link | EXCLUDED | Keep it off public website; use for hackathon/developer submission |

\| Logo/wordmark | PENDING ASSET DEVELOPMENT | Create original approved files and variants |

\| Brand symbol | PENDING ASSET DEVELOPMENT | Create original symbol |

\| Favicon | PENDING ASSET DEVELOPMENT | Generate and test |

\| Hero graphics | PENDING ASSET DEVELOPMENT | Create original GTpot graphics |

\| Benefit icons | PENDING ASSET DEVELOPMENT | Create three minimal electric-blue icons |

\| Capability illustrations | PENDING ASSET DEVELOPMENT | Create four original illustrations |

\| Final CTA artwork | PENDING ASSET DEVELOPMENT | Create original brand artwork |

\| Social share image | PENDING ASSET DEVELOPMENT | Create original Open Graph image |

\| Stellar contract address | PENDING CONFIGURATION | Publish only after deployment and verification |

\| Testnet explorer URLs | PENDING CONFIGURATION | Verify network and transaction URL format |

\| Freighter installation URL | PENDING CONFIGURATION | Use a verified official destination |

\| Terms | LEGAL REVIEW REQUIRED | Draft from actual operator/service and review |

\| Privacy | LEGAL REVIEW REQUIRED | Match actual data collection and review |

\| Cookie banner | CONDITIONAL | Decide based on actual cookies/tracking and legal obligations |

\| Mobile Freighter connection | REQUIRES VERIFICATION | Test supported mobile connection path |

\| Mainnet launch | FUTURE | Requires technical, security, legal and operational review |



Never use fabricated account URLs, wallet addresses, contract addresses, explorer links, partnerships or user metrics.



\---



\# SECTION 15 — UI/UX REFERENCE AND DESIGN DIRECTION



\## 15.1. Reference context



The user supplied a \*\*desktop, full-page Base website screenshot\*\* as a visual and structural reference.



The original attachment must be inspected again in the Agent Mode conversation. This written description does not replace reviewing the actual screenshot, especially for spacing, exact component arrangement, visual details and responsive derivation.



The reference was supplied as design inspiration, \*\*not as content or branding to copy\*\*.



\## 15.2. Useful patterns to adapt



\- Minimal, dark visual presentation.

\- Strong headline and supporting-copy hierarchy.

\- Centered hero.

\- Two visually distinct capsule CTAs.

\- Command-style input/panel below the hero.

\- Thin outlined information cards.

\- Small blue iconography.

\- Generous but controlled spacing.

\- Section label above a larger heading.

\- A visual section with product capability illustrations.

\- Full-width accent-colored CTA.

\- Multi-column footer adapted to GTpot’s smaller information architecture.



\## 15.3. Reference elements to remove or repurpose



Remove:



\- Announcement banner.

\- Partner and customer logos.

\- Social proof such as user or business counts.

\- Trading, lending and unrelated financial claims.

\- Unsupported statistics.

\- Case studies and customer performance metrics.

\- Base-specific news feed.

\- Base-specific footer artwork.

\- Irrelevant developer or business CTAs.

\- Cookie popup unless actual requirements call for one.



Repurpose:



\- Developer command box as a \*\*functional Pot ID/invitation input\*\*.

\- Trading/payments/lending cards as GTpot’s three benefit cards.

\- Agent setup section as an interactive GTpot workflow preview.

\- Capability cards as original GTpot product illustrations.

\- Final CTA as Create Pot / Join Pot.



\## 15.4. Must not copy



Do not copy:



\- Base logo or wordmark.

\- Base-specific text or slogans.

\- Base’s proprietary illustrations, symbols or graphics.

\- Base’s distinctive footer artwork.

\- Partner logos or their arrangement as false endorsements.

\- Any copy written for Base or its specific services.

\- Any component that creates confusion that GTpot is affiliated with Base.



The GTpot website should have its own logo, original artwork, original copy and identifiable visual system.



\## 15.5. Responsive expectations



The supplied design is desktop. Derive tablet and mobile designs intentionally, not by scaling down the desktop.



\- No horizontal overflow.

\- Use a mobile menu.

\- Stack three benefits cards on small screens.

\- Reflow the workflow and preview.

\- Use responsive illustrations.

\- Ensure controls remain touch-friendly.

\- Do not rely on hover.

\- Ensure inputs work with mobile keyboards.

\- Display long wallet addresses and Pot IDs without breaking layouts.

\- Verify Freighter’s actual mobile connection limitations.

\- A responsive web experience is in scope; a native mobile app is not.



Breakpoints such as mobile/tablet/desktop were discussed only as recommendations. Exact breakpoint values remain a design/implementation decision.



\---



\# SECTION 16 — VISUAL DESIGN AND ASSET REQUIREMENTS



\## 16.1. Approved overall direction



The user approved a dark charcoal and electric-blue direction based on the supplied reference, while retaining independent GTpot branding.



\### Palette requirements



\- Near-black/charcoal backgrounds.

\- Electric-blue primary accent.

\- Near-white primary text.

\- Muted gray secondary text.

\- Subtle low-contrast borders.



\*\*Exact color values are not established.\*\* Do not invent final hex codes and label them approved. Define them in the future design system and test contrast.



\## 16.2. Typography and layout



\- Modern, geometric or similarly clean sans-serif.

\- Large, centered hero typography.

\- Sentence case.

\- Clear separation between heading, supporting text and actions.

\- Generous whitespace without excessive page length.

\- Consistent content widths and card spacing.

\- Exact font family, type scale and spacing tokens are \*\*PENDING design-system work\*\*.



\## 16.3. Components



Create a consistent design system for:



\- Desktop and mobile headers.

\- Navigation dropdowns.

\- Wallet connection states.

\- Profile dropdown.

\- Primary and secondary capsule buttons.

\- Outlined and filled cards.

\- Command-style Pot ID input.

\- Standard forms and validation states.

\- Tabs and filters.

\- Status indicators.

\- Accordions.

\- Modals and confirmations.

\- Toasts and notifications.

\- Dashboards, member lists and transaction history.

\- Empty states.

\- Footer.

\- Testnet notice.



\## 16.4. Original visual language



Potential GTpot visual themes approved as a design direction, not finished artwork:



\- Circular movement.

\- Members connected around a shared pot.

\- Pooled contributions.

\- Sequential payouts.

\- Member payment indicators.

\- Transaction records.

\- One highlighted recipient in a rotation.

\- Minimal geometric lines and blue nodes.



\## 16.5. Asset production requirements



Create usable assets, not merely written image prompts:



1\. Primary GTpot wordmark.

2\. GTpot standalone symbol.

3\. Light/dark logo variants.

4\. Favicon.

5\. Hero decorative artwork.

6\. Three benefit icons.

7\. Four capability illustrations.

8\. Interactive workflow preview visuals/components.

9\. Final CTA artwork.

10\. Empty-state illustrations where useful.

11\. Social share/Open Graph image.

12\. Desktop and mobile mockups of all key pages.



Prefer scalable SVG for line icons and geometric illustrations where appropriate; provide needed raster exports for platform use. Make filenames, dimensions, versions and alt text part of the asset handoff.



\### Asset organization



No folder naming convention was approved. A proposed structure for the design phase is:



\`\`\`text

assets/

  brand/

  icons/

  illustrations/

  mockups/

  social/

  exports/

\`\`\`



This is RECOMMENDED, not a requirement already approved by the user.



\## 16.6. Required page mockups



At minimum:



\- Homepage desktop and mobile.

\- Learn/About desktop and mobile.

\- My Pots disconnected, empty and populated states.

\- Create Pot.

\- Join Pot and review state.

\- Individual Pot dashboard.

\- Contribution review and processing.

\- Payout review and completion.

\- Wallet/profile dropdown.

\- Testnet notices in relevant app views.

\- Footer/social placeholder states.



Do not show fabricated live-looking statistics without a clear DEMO treatment.



\---



\# SECTION 17 — TECHNICAL DIRECTION AND IMPLEMENTATION CONTEXT



\## 17.1. Proposed stack from original specification



The original specification suggested:



\- Frontend: Next.js or React.

\- TypeScript.

\- Tailwind CSS.

\- Freighter wallet integration.

\- Official Stellar JavaScript SDK.

\- Soroban smart contracts in Rust.

\- Stellar CLI.

\- Scaffold Stellar, recommended as a development accelerator.

\- Stellar Testnet for development and hackathon submission.

\- Public GitHub repository and README for submission.



These are \*\*technical proposals from the project specification\*\*, not confirmation that the codebase or integrations have been implemented.



\## 17.2. Smart contract responsibilities proposed



One main Soroban contract was proposed to manage:



\- Pot configuration.

\- Contribution amount.

\- Members.

\- Current round.

\- Payment status.

\- Deposits.

\- Payout eligibility and payout logic.

\- Recipient sequence.

\- Round progression.

\- Cycle completion.



The actual storage model, authorization, asset handling, error handling, contract tests, deployment and security behavior are \*\*UNKNOWN until implementation is inspected\*\*.



\## 17.3. Frontend and data architecture



Original direction:



\- Frontend reads pot and transaction state from the Soroban contract.

\- Frontend displays the contract state and initiates wallet-authorized transactions.

\- Most product state should live in the contract.



A traditional backend, indexer, database, cache or relayer was not finalized. Determine whether any is needed for reliable pot discovery, transaction history or performance without inventing that it is already part of the architecture.



\## 17.4. Verification requirements



Before marketing or help content claims a feature is available, verify:



\- Contract address and network.

\- Pot creation behavior.

\- Unique Pot ID behavior.

\- Member capacity and activation rules.

\- Sequential joining order.

\- Whether order can be changed before activation.

\- Locking of membership/order.

\- Deposit denomination and XLM precision.

\- Contract handling of transaction fees.

\- Contribution status accuracy.

\- Payout eligibility.

\- Creator permissions.

\- Recipient enforcement.

\- Round advancement.

\- Final cycle completion.

\- Transaction and error states.

\- Freighter desktop and mobile connection paths.

\- Explorer link format.

\- Testnet configuration and faucet/testing instructions.

\- Contract and frontend tests.



\## 17.5. Hackathon submission requirements



The original project specification states the submission should include:



\- Public GitHub repository.

\- Clear README.

\- What GTpot does.

\- Problem and solution.

\- How to run it locally.

\- How to test the full flow on Testnet.

\- Contract addresses and Testnet transaction hashes.

\- Contract and frontend details required by judges.

\- Screenshots or a demo video, optional but helpful.

\- Only work completed during the hackathon period.



The public GitHub requirement is for submission, \*\*not the public website footer\*\*.



\---



\# SECTION 18 — GITHUB COPILOT HANDOFF REQUIREMENTS



Copilot is expected to use the finished reference package to build the actual GTpot website. Do not begin implementation until that package is prepared and the relevant technical decisions are checked.



\## 18.1. Required handoff package



1\. \*\*Website Content Masterfile\*\*

   - Final website copy.

   - Content statuses and identifiers.

   - Dynamic text templates.

   - Demo data clearly labelled.

   - Production placeholders.

   - Error, loading and success copy.



2\. \*\*Brand Identity and Design System\*\*

   - Final logo and variants.

   - Colors and contrast rules.

   - Typography and scale.

   - Spacing/layout tokens.

   - Buttons, cards, inputs, dialogs, tabs and status components.

   - Responsive rules.



3\. \*\*Page-by-Page UI/UX Specifications\*\*

   - Desktop/tablet/mobile layouts.

   - Route and navigation behavior.

   - Wallet states.

   - Forms and validation.

   - All empty, loading, error, success and confirmation states.



4\. \*\*Actual Visual Assets\*\*

   - Logo, favicon, icons, illustrations, page artwork, social image.

   - Source and production exports.

   - Asset names, dimensions and alt text.



5\. \*\*Desktop and Mobile Mockups\*\*

   - Homepage.

   - Learn/About.

   - My Pots.

   - Create Pot.

   - Join Pot.

   - Pot dashboard.

   - Contribution and payout flows.



6\. \*\*Interaction Specifications\*\*

   - Wallet connection/disconnection.

   - More dropdown and mobile menu.

   - Command-style invitation input and clipboard action.

   - Step-by-step demo.

   - Pot creation, joining and sharing.

   - Contribution and payout transactions.

   - Network and transaction errors.



7\. \*\*Copilot Implementation Guide\*\*

   - Project stack and conventions.

   - Page/component map.

   - Routes.

   - Data and contract interfaces.

   - Environment variables.

   - Wallet/network behavior.

   - Asset locations.

   - Definition of done and acceptance criteria.

   - Explicitly excluded MVP features.



8\. \*\*Production Checklist\*\*

   - Domain and hosting.

   - Verified contract deployment.

   - Social links and support email.

   - Terms and Privacy review.

   - Testnet notices.

   - Accessibility, responsive, browser and transaction testing.



\## 18.2. Copilot constraints



Instruct Copilot not to:



\- Invent content, integrations or data.

\- Add unsupported statistics, partnerships or assets.

\- Add USDC or unapproved features.

\- expose a GitHub link on the public website.

\- Present Testnet as Mainnet.

\- Mark demo users or preview records as real.

\- hardcode production placeholders as active destinations.

\- Claim an operation succeeded before the chain confirms it.

\- omit responsive states.

\- replace approved copy without authorization.



\---



\# SECTION 19 — OUTSTANDING TASKS AND NEXT PHASE



\## 19.1. Completed planning work



\- Project concept, problem and proposed solution documented.

\- Brand name, tagline and homepage headline established.

\- Brand personality, messaging approach and values established.

\- Universal audience direction selected.

\- Website navigation and header behavior defined.

\- Base screenshot analyzed as a design reference; original image still needs inspection in Agent Mode.

\- Homepage structure and main copy developed.

\- Functional command-style invitation input specified.

\- Benefit card choices and copy selected by the user.

\- How It Works heading and content direction selected.

\- Interactive product preview direction selected.

\- Product configuration decisions recorded.

\- Core application page content drafted.

\- Contribution/payout experience drafted.

\- Footer, Testnet, social and email requirements recorded.

\- Learn, About, FAQ and legal-content requirements drafted.

\- SEO and metadata suggestions drafted.

\- Accessibility and microcopy requirements recorded.

\- Copilot handoff package defined.



\## 19.2. Unresolved product/technical questions



These cannot be safely guessed:



1\. Is the configured member count a capacity only, or the exact number required to activate the pot?

2\. What minimum and maximum member counts does the MVP support?

3\. What precise XLM amount limits and decimal precision are allowed?

4\. Can a pot be cancelled before activation?

5\. Are refunds or withdrawals supported at any state?

6\. What happens if a member permanently stops contributing?

7\. Is there an administrative recovery procedure for a stalled pot?

8\. How are duplicate joins and duplicate contributions prevented?

9\. Pot ID format is approved as `POT-XXXXXXXX`; technical verification remains for generation, collision and uniqueness behavior.

10\. Is a backend/indexer needed for pot discovery or history?

11\. What mobile Freighter connection environments are supported?

12\. Which transaction explorer will be used?

13\. What exact operator/legal entity and jurisdiction apply?

14\. What are the actual data practices for Privacy content?

15\. Will XLM asset handling use native Stellar asset mechanics exactly as planned? Verify against the contract implementation.



These are implementation or legal decisions—not missing marketing preferences.



\## 19.3. Pending production configuration



\- Create and verify \`support\@grouptrustpot.xyz\`.

\- Configure X profile URL.

\- Configure Telegram community URL.

\- Configure Discord invite URL.

\- Configure domain DNS, HTTPS and hosting.

\- Deploy and verify the contract address.

\- Configure correct Testnet explorer links.

\- Verify official Freighter install/link destination.

\- Complete Terms and Privacy with legal review.

\- Confirm if a cookie/analytics consent mechanism is required.

\- Finalize social-sharing image.

\- Replace social placeholders before enabling links.



\## 19.4. Design and asset work



\- Reinspect the original Base desktop UI/UX attachment.

\- Create the GTpot wordmark and symbol.

\- Establish exact colors, typefaces, scale and spacing.

\- Create favicon and logo variants.

\- Create original hero artwork.

\- Create three benefit icons.

\- Create four capability illustrations.

\- Build visual assets for the interactive workflow preview.

\- Create final CTA artwork and useful empty-state graphics.

\- Produce desktop, tablet and mobile mockups.

\- Define a consistent responsive component system.

\- Confirm production asset export formats and naming.



\## 19.5. Website implementation and integration



\- Choose the final frontend framework from the proposed options.

\- Verify Freighter integration.

\- Verify Stellar SDK and Soroban contract calls.

\- Implement the approved routes and navigation.

\- Implement wallet-dependent My Pots states.

\- Implement Pot ID/invitation handling.

\- Implement forms, validation and transaction confirmation states.

\- Connect real contract data; do not substitute demo data in live views.

\- Integrate the creator/curator activation sequence and the permissionless payout sequence.

\- Implement transaction history and explorer links if supported.

\- Add network-dependent Testnet/Mainnet labelling.

\- Keep the responsive website separate from any future native mobile app.



\## 19.6. Testing and release



\- Test create, join, contribute, payout, next-round and cycle-completion flows on Testnet.

\- Test creator permissions and unauthorized actions.

\- Test full and incomplete pots.

\- Test pending contributions and payout blocking.

\- Test wallet rejection, network mismatch, insufficient XLM and transaction failure.

\- Test repeat submissions and duplicate actions.

\- Test all desktop, tablet and mobile layouts.

\- Test accessible keyboard navigation, labels, focus, contrast and reduced motion.

\- Verify all links and placeholders.

\- Confirm no fabricated statistics, partners or social destinations are published.

\- Prepare public GitHub repository and judge-ready README.

\- Supply deployment addresses and transaction hashes only after verification.

\- Create screenshots/demo material if helpful for submission.



\---



\# FINAL LIST OF IMPORTANT CONFIRMED DECISIONS



1\. \*\*Brand:\*\* GTpot — Group Trust Pot.

2\. \*\*Domain:\*\* \`grouptrustpot.xyz\`.

3\. \*\*Tagline:\*\* \*\*“Pot in. Pay out.”\*\*

4\. \*\*Homepage headline:\*\* \*\*“A better way to save together.”\*\*

5\. \*\*Hero description:\*\* \*\*“Group savings, made simple and accessible with GTpot. Powered by Stellar.”\*\*

6\. \*\*Brand personality:\*\* Premium and professional.

7\. \*\*Brand values:\*\* Trust, with accessibility as a supporting value.

8\. \*\*Messaging approach:\*\* 85% brand-first, 15% product-focused.

9\. \*\*Audience positioning:\*\* Universal.

10\. \*\*Network:\*\* Stellar Testnet for the hackathon deployment.

11\. \*\*MVP asset:\*\* XLM only; no USDC or multi-asset support.

12\. \*\*Wallet:\*\* Freighter is the intended wallet; actual integration requires verification.

13\. \*\*Pot names:\*\* Members can create custom-named pots.

14\. \*\*Rounds:\*\* Manually managed; no recurring automatic payments or deadlines.

15\. \*\*Payout order:\*\* Creator first, followed by members in joining order.

16\. \*\*Activation:\*\* All configured members must join before the creator starts the first round.

17\. \*\*Membership:\*\* Locked after activation.

18\. \*\*Payout eligibility:\*\* All required contributions must be received.

19\. \*\*Payout execution:\*\* Permissionless after full funding; the contract determines recipient and amount.

20\. \*\*Next round:\*\* Creator or curator-controlled after payout.

21\. \*\*Completion:\*\* The cycle ends after every member has received one payout.

22\. \*\*Hero actions:\*\* Primary \*\*Create Pot\*\* with plus icon; secondary \*\*Join Pot\*\*.

23\. \*\*Command component:\*\* Functional Pot ID/invitation input with clipboard paste and subtle command cursor.

24\. \*\*Benefits cards:\*\* Transparent contributions, rotating payouts, low-cost transactions; exact user-selected descriptions are in Section 6.

25\. \*\*Marketing Testnet treatment:\*\* Keep Testnet out of prominent marketing; show discreetly in footer and clearly in relevant app/transaction contexts.

26\. \*\*Responsive design:\*\* Desktop, tablet and mobile web experience is in scope; native mobile applications are not.

27\. \*\*GitHub:\*\* Required as a hackathon/development repository, but excluded from public website navigation and footer.

28\. \*\*Footer:\*\* Include X, Telegram and Discord icons even while their destinations are placeholders; do not invent actual URLs.

29\. \*\*Support email:\*\* \`support\@grouptrustpot.xyz\` is a proposed placeholder, not a verified active mailbox.

30\. \*\*Legal pages:\*\* Terms and Privacy are planned but require accurate operational details and professional legal review.

31\. \*\*Design reference:\*\* The supplied Base screenshot is inspiration only. Create independent GTpot branding, graphics and copy.



\# UNRESOLVED QUESTIONS



\- Exact configured member limits and whether the selected member count is capacity or a required target.

\- Exact XLM amount and precision constraints.

\- Pot cancellation, refunds and withdrawals.

\- Handling of a permanently stalled or defaulting member.


\- Whether a backend/indexer is required.

\- Verified desktop and mobile Freighter support.

\- Actual deployed contract, explorer and hosting details.

\- Operator/legal entity and jurisdiction.

\- Actual data collection and privacy practices.

\- Final colors, font family, responsive breakpoints and asset specifications.



\# OUTSTANDING TASKS



1\. Inspect the original UI/UX attachment again in Agent Mode.

2\. Confirm outstanding contract and product rules.

3\. Create the GTpot design system, logo and original visual assets.

4\. Produce page-by-page desktop and mobile mockups.

5\. Complete legal review and production contact/social configuration.

6\. Implement the website and smart contract integrations.

7\. Test the full flow on Stellar Testnet.

8\. Prepare the public repository and judge-ready README.

9\. Assemble the production handoff package for GitHub Copilot.


