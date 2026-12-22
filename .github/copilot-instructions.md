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
