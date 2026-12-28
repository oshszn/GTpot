# GTpot

Pot in. Pay out.

GTpot is a Stellar Testnet website prototype for organizing rotating group savings. Wallet connection and server-verified SEP-10 sessions are implemented. A server-side application metadata/Pot API and Soroban transaction-preparation and confirmation flow are implemented; on-chain state remains outside the application database. The verified Testnet deployment listed below is the configured contract for this environment.

## Run locally

Requirements: Node.js 20 or newer.

```powershell
npm.cmd ci
npm.cmd start
```

The local server listens on `http://127.0.0.1:4173` by default. It creates a local SEP-10 signing key in `.gtpot-sep10-dev-key` when one is not configured and uses local JSON persistence when Supabase is not configured. These development fallbacks are disabled for production.

For application/Pot APIs, configure:

- `GTPOT_STELLAR_NETWORK=testnet`
- `GTPOT_TESTNET_RPC_URL`
- `GTPOT_CONTRACT_ID` after verified deployment
- `GTPOT_NATIVE_XLM_SAC` optionally; if unset, the canonical Testnet SAC is used

The backend prepares user-authorized Soroban transactions but never signs financial transactions or
holds wallet secret keys. `/api/contracts/submit` accepts a wallet-signed XDR, preserves its
transaction hash before sending, and treats `NOT_FOUND` and temporary RPC errors as unresolved.
Creation is reported as confirmed only after Testnet success and a readback of the created Pot.
Application metadata without verified contract state is not presented as an on-chain Pot.

Verified Testnet deployment:

- Contract ID: `CBJMAFXCN5GEIQ6QZRHHS3MIQAN4HOIAFSSMCARUKLRM45WEV4LM6HMH`
- Network: Stellar Testnet
- Native XLM SAC: `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- Initialization transaction: `9c0aa55cee4ff5b5b73fe0540923cfa93830275c6ef99d8c8caddf1432b65f5a`
- Pot lifecycle test Pot: `POT-A0000001`

Set `GTPOT_CONTRACT_ID` only to this verified contract ID for this environment. A different
deployment requires re-running network/SAC validation and replacing the contract ID explicitly.

## Testnet contract deployment

The contract deployment script is:

```powershell
powershell -ExecutionPolicy Bypass -File contracts/gtpot/deploy-testnet.ps1 -SourceAccount <stellar-key-alias>
```

The script verifies Testnet network identity and the canonical native XLM SAC before deployment.
It requires an authorized Stellar CLI identity or key stored through the CLI. Never place a
secret key directly in `.env`, source control or a chat message. After deployment, set
`GTPOT_CONTRACT_ID` to the returned contract ID and restart the backend.

## Production configuration

Production startup requires:

- `NODE_ENV=production`
- `PORT`
- `GTPOT_APP_ORIGIN`, the canonical HTTPS origin for the website
- `GTPOT_AUTH_DOMAIN`, matching the domain configured for SEP-10
- `GTPOT_SEP10_SIGNING_KEY`, configured securely and matching the SEP-10 signing key published for that domain
- `SUPABASE_URL` and an `sb_secret_`-prefixed `SUPABASE_SECRET_KEY` for server-side profile/session persistence

Set secrets through the hosting provider's secret manager, never in source control. Configure HTTPS at the hosting edge. Production uses a `Secure`, `HttpOnly`, `SameSite=Lax`, `__Host-` session cookie. Do not copy the development signing key into production.

## Indexer worker operations

The Soroban indexer and notification processor run as a separate persistent process via `npm run worker`; deploying the Vercel API does not start that process. See [docs/indexer-worker.md](./docs/indexer-worker.md) for the required host, lease, restart, and health-reporting setup.

## Checks

```powershell
npm.cmd test
npm.cmd run build
node --check app.js
```

The current build check verifies required frontend files exist; it does not build a Soroban contract or prove end-to-end financial flows.

## Phase 1 automated QA setup

The local QA environment uses exactly four disposable Stellar Testnet wallets:

```powershell
npm.cmd run qa:setup
npm.cmd run qa:wallets
npm.cmd run qa:fund
npm.cmd run qa:verify
npm.cmd run qa:cli
npm.cmd run qa:browser
npm.cmd run qa:status
```

The secret wallet registry is `.gtpot-qa-secrets.local.json`; it is Git-ignored and must remain local.
Public role/public-key information is in `qa/gtpot-qa-wallets.json`. Browser and application code must not
receive QA secret keys. Playwright diagnostics and the Phase 1 report are written under `artifacts/qa/`.

## Current release boundary

The app is not production-ready as a financial product. It is restricted to Stellar Testnet and uses the verified deployment listed above; Testnet assets have no real monetary value. Legal terms and privacy disclosures still require review against the final operator, data flows, and applicable jurisdictions. Do not send real assets to this prototype.
