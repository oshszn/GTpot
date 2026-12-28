# GTpot indexer worker operations

## Process model

Run `npm run worker` as one long-lived Node.js background worker, separate from the website/API deployment. The process scans bounded ledger ranges, saves continuation cursors for interrupted ranges, and resumes from the saved checkpoint after restart. It also processes the notification outbox.

The worker requires the shared Supabase store and the existing network, RPC, contract, and native XLM SAC configuration. It fails at startup rather than silently using the local JSON fallback when shared storage is unavailable.

The worker acquires a time-limited lease before indexing. The lease uses a separate key in the existing `gtpot_indexer_checkpoints` table; it does not change the table schema or the successful checkpoint row. A single lease owner is allowed per network/contract. The worker heartbeats every 20 seconds, and the 60-second lease expires after an abrupt stop. A restarted process waits for a live lease to expire before trying ownership, then resumes from the saved checkpoint. A graceful `SIGTERM`/`SIGINT` stops new cycles, waits for active work, and releases the lease. Indexed events remain idempotent by their event ID, so a resumed cursor can safely encounter a previously saved page.

Successful checkpoint timestamps advance only after an entire bounded scan completes. Saving an incomplete cursor does not mark that range successful. The worker retries transient failures with bounded exponential backoff; when a cycle reaches its batch limit, it resumes catch-up promptly instead of waiting for the normal polling interval.

## Hosting and restart

Vercel Functions are request-scoped and do not host this process. Vercel Hobby cron jobs are limited to one run per day, with imprecise start time, and Hobby function duration is capped at 300 seconds. Those limits do not meet the worker's continuous polling and catch-up model. Keep the existing Vercel website/API deployment separate and use either:

1. An existing always-on host with a process supervisor configured to restart `npm run worker` after failure; or
2. A dedicated managed background-worker service configured for one replica and automatic restart.

Do not use a sleeping/free web-service instance as a substitute for a persistent worker. Do not configure multiple worker replicas. The shared lease protects against accidental duplicate owners, but the intended production topology is one supervised worker process.

The worker needs `GTPOT_STELLAR_NETWORK`, `GTPOT_TESTNET_RPC_URL`, `GTPOT_CONTRACT_ID`, `SUPABASE_URL`, and `SUPABASE_SECRET_KEY` in the host's secret/configuration manager. `GTPOT_NATIVE_XLM_SAC` may be omitted to use the canonical Testnet SAC; if set, it must match that SAC. Use the same Testnet contract configuration as the API. Never put secrets in source control or logs. No new Supabase migration, Vercel function, DNS entry, or public worker port is required.

## Health and recovery

`GET /api/indexer/status` reports the checkpoint and a separate `worker` object:

- `running`: an unexpired worker lease is being heartbeated.
- `stale`: a lease exists but has expired; the process may have crashed or stopped heartbeating.
- `stopped`: the worker released its lease during graceful shutdown.
- `not_observed`: no lease has been recorded; API availability does not imply a worker is running.

The worker object also reports its heartbeat, last cycle time/status, consecutive failures, and whether it is reporting an error. Check `lastSuccessfulAt` and the checkpoint ledger separately from worker liveness: a live worker can still be behind, and a stopped worker's last successful checkpoint remains available for restart.

The repository does not configure or provision a production worker host. Production hosting and secret configuration must be reviewed and approved separately before starting the worker.
