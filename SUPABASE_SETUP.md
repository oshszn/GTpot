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
- The linked project reports migrations `20261222000000` and `20261222140000` applied. The latter creates versioned Terms, Risk Disclosure and Privacy acceptance records; this audit did not inspect live acceptance rows.

## Next phase

The profile/session Supabase integration is complete. Soroban financial-contract implementation and deployment remain a separate, unapproved phase. On-chain pot state is not stored in Supabase.
