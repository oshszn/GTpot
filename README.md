# GTpot

Pot in. Pay out.

GTpot is a Stellar Testnet website prototype for organizing rotating group savings. Wallet connection and server-verified SEP-10 sessions are implemented; pot creation, joining, and dashboards remain local demos. There is no deployed Soroban financial contract and the application cannot handle real pooled funds.

## Run locally

Requirements: Node.js 20 or newer.

```powershell
npm.cmd ci
npm.cmd start
```

The local server listens on `http://127.0.0.1:4173` by default. It creates a local SEP-10 signing key in `.gtpot-sep10-dev-key` when one is not configured and uses local JSON persistence when Supabase is not configured. These development fallbacks are disabled for production.

## Production configuration

Production startup requires:

- `NODE_ENV=production`
- `PORT`
- `GTPOT_APP_ORIGIN`, the canonical HTTPS origin for the website
- `GTPOT_AUTH_DOMAIN`, matching the domain configured for SEP-10
- `GTPOT_SEP10_SIGNING_KEY`, configured securely and matching the SEP-10 signing key published for that domain
- `SUPABASE_URL` and an `sb_secret_`-prefixed `SUPABASE_SECRET_KEY` for server-side profile/session persistence

Set secrets through the hosting provider's secret manager, never in source control. Configure HTTPS at the hosting edge. Production uses a `Secure`, `HttpOnly`, `SameSite=Lax`, `__Host-` session cookie. Do not copy the development signing key into production.

## Checks

```powershell
npm.cmd test
npm.cmd run build
node --check app.js
```

The current build check verifies required frontend files exist; it does not build a Soroban contract or prove end-to-end financial flows.

## Current release boundary

The app is not production-ready as a financial product. It is restricted to Stellar Testnet, has no deployed Soroban contract, and pot operations are explicitly demos. Legal terms and privacy disclosures still require review against the final operator, data flows, and applicable jurisdictions. Do not send real assets to this prototype.
