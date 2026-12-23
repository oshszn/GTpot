# GitHub Copilot GTpot Instructions

Before starting work on this project, Copilot must perform mandatory GTpot onboarding:

1. Read root-level `AGENTS.md`.
2. Locate and inspect `reference-docs/GTpot_Agent_Skills_Package/`.
3. Read both `SKILL.md` files completely:
   - `reference-docs/GTpot_Agent_Skills_Package/gtpot-project-master-brief/SKILL.md`
   - `reference-docs/GTpot_Agent_Skills_Package/gtpot-product-technical-specification/SKILL.md`
4. Consult the companion:
   - `GTpot_Project_Master_Brief.md`
   - `GTpot_Product_Technical_Development_Specification.md`
5. Check relevant authoritative update registers, approved decisions, open questions and phase boundaries.
6. Inspect the existing implementation and determine task fit before planning or editing.

This applies to every task regardless of size or apparent relevance, including UI, frontend, backend, database/Supabase, smart contracts, testing, refactoring, deployment and configuration. If the package cannot be read, report that limitation rather than pretending onboarding occurred.

Project-specific agent skills are installed under `.github/skills/gtpot-project-master-brief/` and `.github/skills/gtpot-product-technical-specification/`. Load the relevant skill and its companion references before implementation. Do not replace the repository-wide onboarding rules with skill content.

Treat the latest explicit decisions and update register in the master brief as authoritative over preserved historical proposals. Do not silently change product decisions or invent missing requirements. Preserve the existing architecture and working behavior, and use no Supabase or Soroban implementation unless the active task explicitly enters those authorized phases.

## Preserve public website content

- For frontend, backend, security, audit, testing, and documentation work, preserve the existing public website's identity, copy, page structure, navigation, routes, and visual design unless the user specifically authorizes a change.
- Do not rewrite public-facing product copy because implementation is incomplete or because an unrelated task involves security, production readiness, testing, or documentation.
- Do not add repeated demo, prototype, or incomplete-development disclaimers to ordinary website content. Keep implementation status, blockers, and future work in internal documentation or designated development tracking.
- Do not claim a feature is live unless that is verified. Show genuine environment or availability information only in an appropriate technical interface when useful and accurate.
- For exact restoration requests, use the requested Git snapshot as the source, compare every affected frontend file, and preserve only changes verified to predate the work being reversed. Do not reconstruct copy from memory or make unrequested visual improvements.
