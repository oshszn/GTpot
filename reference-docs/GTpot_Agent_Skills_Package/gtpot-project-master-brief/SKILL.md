---
name: gtpot-project-master-brief
description: Use for GTpot project-wide context, official identity and messaging, website content, design/UX decisions, copy, page structure, project handoffs, and cross-phase planning. Read the companion master brief before making changes.
---

# GTpot Project Master Brief Skill

## Required source

Before doing project-wide work, read `GTpot_Project_Master_Brief.md` in this skill folder. It contains the authoritative update register and the full preserved original handoff. Also consult the companion `GTpot_Product_Technical_Development_Specification.md` when a task touches product behavior or engineering.

## Operating rules

1. Apply the source-of-truth precedence in the master brief. Latest explicit user decisions override older documents and agent suggestions.
2. The current official tagline is **“Save together. Receive in turns.”** The homepage headline is **“A better way to save together.”** Do not revive “Pot in. Pay out.” as the current official tagline.
3. Preserve GTpot spelling and capitalization. Do not invent brand claims, statistics, partners, user data, active social destinations, contact channels or deployment facts.
4. Treat the original handoff's statuses literally. Recommendations are not approvals; demos are not live data; placeholders are not active services; planned features are not implemented features.
5. When writing website copy, preserve the approved messaging, terminology, page structure and product limitations in the master brief. Do not silently rewrite approved copy.
6. Keep Testnet disclosures accurate and contextual. Never imply Mainnet or real monetary value for Testnet assets.
7. Do not put the public GitHub repository in public website navigation/footer under the current decision; it remains a hackathon submission requirement.
8. Do not claim legal compliance or publish final legal terms/privacy text without actual operator/data details and appropriate review.
9. For code changes, inspect the existing repository and preserve working architecture. Do not rebuild or delete existing work without explicit authorization.
10. If a requirement is missing or sources conflict without a clear later decision, label it **OPEN — USER CONFIRMATION REQUIRED** and ask one focused question only when the task cannot proceed safely.
11. Keep changes scoped to the user's request. Do not introduce unrelated redesigns, features, integrations or dependencies.
12. At completion, report exactly what changed, what was verified, what was not verified, and any remaining blockers. Never claim tests or deployment succeeded unless actually run and observed.

## Current project sequence guardrail

The frontend and wallet/account/session backend are implemented. The dedicated Supabase profile/session integration is implemented and verified. Soroban contract preparation is complete, but financial contract implementation and deployment are not approved or started. Do not add another Supabase migration or begin Soroban implementation unless the current task explicitly authorizes it.
