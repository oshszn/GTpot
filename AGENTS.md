# GTpot Agent Instructions

## MANDATORY PROJECT ONBOARDING — READ BEFORE EVERY TASK

Before planning or modifying any GTpot project task, compatible agents must:

1. Locate and read the root-level `AGENTS.md`.
2. Locate and inspect `reference-docs/GTpot_Agent_Skills_Package/`.
   The package location was supplied as `reference docs/`, but this project uses the workspace directory `reference-docs/`.
3. Read both project `SKILL.md` files completely:
   - `reference-docs/GTpot_Agent_Skills_Package/gtpot-project-master-brief/SKILL.md`
   - `reference-docs/GTpot_Agent_Skills_Package/gtpot-product-technical-specification/SKILL.md`
4. Consult the relevant companion references:
   - `gtpot-project-master-brief/GTpot_Project_Master_Brief.md`
   - `gtpot-product-technical-specification/GTpot_Product_Technical_Development_Specification.md`
5. Check applicable update registers, approved decisions, open questions and phase boundaries before planning.
6. Inspect existing implementation and determine how the request fits the current architecture and development sequence.

These onboarding steps apply even for apparently small tasks, including:

- New features.
- Bug fixes.
- UI changes.
- Backend changes.
- Database and Supabase integration.
- Smart contract development.
- Testing.
- Refactoring.
- Deployment and configuration.
- Documentation and repository work.

Do not skip onboarding because source code or a user request appears sufficient. If required documentation cannot be found or read, report that limitation explicitly and do not pretend onboarding was completed.

## Installed project skills

Copilot may discover project-specific instructions in:

- `.github/skills/gtpot-project-master-brief/SKILL.md`
- `.github/skills/gtpot-product-technical-specification/SKILL.md`

These skill directories include their required companion reference documents. Read the relevant skill and reference for project-wide or engineering work. Project skills supplement rather than replace this mandatory onboarding section.

## Source and change-control rules

- Treat the reference package as authoritative, with the latest explicit dated decisions taking precedence over older historical proposals.
- Never silently change established product decisions or invent missing requirements.
- Label unresolved or conflicting decisions `OPEN — USER CONFIRMATION REQUIRED`.
- Inspect existing code before modification. Preserve working functionality and avoid rebuilds or destructive rewrites.
- Verified project status:
  - Frontend and temporary backend are implemented.
  - Supabase profile/session persistence is implemented and verified.
  - Soroban preparation is complete, but financial contract implementation and deployment are not approved or started.
- Do not pull an unapproved Supabase or Soroban task into unrelated work.
- Do not claim tests, deployment or wallet/contract outcomes unless actually run and observed.

## GTpot guardrails

- MVP asset is XLM only on Stellar Testnet.
- The creator is the first member and first payout recipient.
- Payout order is sequential; membership and payout order are locked after activation.
- Contributions are fixed and manual.
- Payout is permissionless after the round is fully funded.
- A separate payout transaction must derive recipient and amount from contract state.
- USDC/multi-asset support and administrative recovery are not in MVP.
- The contract is one shared Soroban instance with pot-scoped storage and accounting.
- Never request or store secret keys or recovery phrases.
- Critical contract rules must be enforced on-chain rather than only in frontend UI.
