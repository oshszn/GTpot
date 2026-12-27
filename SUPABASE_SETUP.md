# GTpot Supabase Setup

## Project

- Project name: GTpot
- Project reference: `hujqjgfpbjldsaqvslmz`
- Project URL: `https://hujqjgfpbjldsaqvslmz.supabase.co`
- Region: West EU (Ireland) (`eu-west-1`)

## Scope

This phase documents the completed Supabase profile/session integration. The database migration, profile/session persistence and RLS checks are implemented. Pot and financial lifecycle state remains outside Supabase.

## Environment

The Node server loads `.env.local` with `dotenv`. `.env.local` is Git-ignored.

Configuration values:

- `GTPOT_AUTH_DOMAIN=grouptrustpot.xyz`
- `SUPABASE_PROJECT_REF=hujqjgfpbjldsaqvslmz`
- `SUPABASE_URL=https://hujqjgfpbjldsaqvslmz.supabase.co`

The existing SEP-10 signing key setup is unchanged. `GTPOT_SEP10_SIGNING_KEY` should be set only through a secure server environment if overriding `.gtpot-sep10-dev-key`; never commit or paste the value into source, documentation or chat.

`SUPABASE_PUBLISHABLE_KEY` is not required by the current server-backed profile/session implementation and is not used by frontend code. `SUPABASE_SECRET_KEY` remains server-only and is used by `storage-supabase.js`.

## CLI

Supabase CLI is installed as a project dev dependency. Run commands through npm-compatible scripts:

```powershell
npm.cmd exec -- supabase --version
npm.cmd exec -- supabase init
npm.cmd exec -- supabase login
npm.cmd exec -- supabase link --project-ref hujqjgfpbjldsaqvslmz
npm.cmd exec -- supabase projects list
```

Do not put a personal access token or database password in `.env.local` or source control.

## Authentication and linking

CLI browser login requires the user's authorization. If linking requests a database password, enter it directly into the official CLI prompt.

## Local structure

`supabase/config.jsonc` is generated for local configuration. The migrations directory contains the profile/session migration and the versioned legal-acceptance migration.

## Application backend migration

Apply `20261224000000_gtpot_application_backend.sql` for application Pot metadata,
transaction tracking, notifications, notification preferences, indexer checkpoints
and contract events. These tables are server-mediated and direct browser access is
denied by RLS. Pot and financial state remain derived/application metadata; the
Soroban contract remains authoritative.

The local migration lint in this workspace could not connect to
`127.0.0.1:54322` because the local Supabase/Postgres stack was not running.
Run `supabase start` and `supabase db lint --local` before claiming applied
migration verification.

## Verification

- Project name/reference/region: observed in the shared Supabase dashboard.
- Project URL: derived from the verified project reference.
- Publishable key: available in dashboard API Keys but not required/stored for this preparation phase.
- Secret key: must not be displayed or stored.
- CLI installation: verified Supabase CLI 3.7.0 as a project dev dependency.
- CLI authentication: verified.
- CLI project link: verified for `hujqjgfpbjldsaqvslmz` (GTpot).
- Local Supabase database: not running; `supabase migration list` could not connect to `127.0.0.1:54322`.
- Migration `20261222000000_initial_gtpot_profiles_sessions.sql` applied to the linked GTpot project.
- Tables `gtpot_profiles` and `gtpot_sessions` are present.
- RLS is enabled and client/anon access is denied; server operations use the secret-key Supabase client.
- Existing JSON storage contained 0 profiles and 0 sessions. It was backed up and migration completed with zero records.
- Server-backed profile creation, duplicate prevention, session restoration and logout invalidation were verified with controlled SDK test keypairs.
- Publishable-key access was denied by RLS for profile reads.
- The linked project reports migrations `20261222000000` and `20261222140000` applied. The latter stores versioned Terms, Risk Disclosure and Privacy records and records the join context; this audit did not inspect live acceptance rows.
- The legal table is off-chain application evidence. It must distinguish affirmative Terms/Policy acceptance from Risk Disclosure presentation/acknowledgement and Privacy notice presentation.
- Contract joining must use pinned, canonical document versions and a verifiable approval reference; Supabase must not calculate financial eligibility or replace the contract’s join authorization.

## Next phase

The profile/session Supabase integration is complete. Soroban financial-contract implementation and deployment remain a separate, unapproved phase. On-chain pot state is not stored in Supabase.
