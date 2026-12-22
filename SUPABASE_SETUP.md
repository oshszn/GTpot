# GTpot Supabase Setup

## Project

- Project name: GTpot
- Project reference: `hujqjgfpbjldsaqvslmz`
- Project URL: `https://hujqjgfpbjldsaqvslmz.supabase.co`
- Region: West EU (Ireland) (`eu-west-1`)

## Scope

This phase prepares local tooling and configuration only. It does not create tables, apply migrations, migrate JSON data or modify the application backend for Supabase.

## Environment

The Node server loads `.env.local` with `dotenv`. `.env.local` is Git-ignored.

Preparation values:

- `GTPOT_AUTH_DOMAIN=grouptrustpot.xyz`
- `SUPABASE_PROJECT_REF=hujqjgfpbjldsaqvslmz`
- `SUPABASE_URL=https://hujqjgfpbjldsaqvslmz.supabase.co`

The existing SEP-10 signing key setup is unchanged. `GTPOT_SEP10_SIGNING_KEY` should be set only through a secure server environment if overriding `.gtpot-sep10-dev-key`; never commit or paste the value into source, documentation or chat.

`SUPABASE_PUBLISHABLE_KEY` is not required by the current temporary backend and has not been added. `SUPABASE_SECRET_KEY` must remain server-only and is not required for this preparation phase.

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

`supabase/config.jsonc` is generated for local configuration. `supabase/migrations/` is reserved for future migrations and is intentionally empty.

## Verification

- Project name/reference/region: observed in the shared Supabase dashboard.
- Project URL: derived from the verified project reference.
- Publishable key: available in dashboard API Keys but not required/stored for this preparation phase.
- Secret key: must not be displayed or stored.
- CLI installation: verified Supabase CLI 3.7.0 as a project dev dependency.
- CLI authentication: verified.
- CLI project link: verified for `hujqjgfpbjldsaqvslmz` (GTpot).
- Local `supabase status`: not usable because Docker Desktop or Podman is not available on PATH in this environment.
- Migration `20261222000000_initial_gtpot_profiles_sessions.sql` applied to the linked GTpot project.
- Tables `gtpot_profiles` and `gtpot_sessions` are present.
- RLS is enabled and client/anon access is denied; server operations use the secret-key Supabase client.
- Existing JSON storage contained 0 profiles and 0 sessions. It was backed up and migration completed with zero records.
- Server-backed profile creation, duplicate prevention, session restoration and logout invalidation were verified with controlled SDK test keypairs.
- Publishable-key access was denied by RLS for profile reads.

## Next phase

The actual Supabase integration will decide which profile/session/application data is appropriate for Supabase, define migrations and RLS, and update the backend through modular service boundaries. On-chain pot state remains authoritative in the later contract phase.
