# GRACEX private hosted paper-research release 2026.12.06.7

Deploy only to the existing `gracex-release` branch and existing Cloudflare Worker `gracex`. Keep the existing D1 binding `DB`, database `gracex-alerts`, VAPID keys, and owner code. Do not reset or recreate the database. This release does not place orders, connect a broker, or transfer the local journal to the cloud.

## Build and deploy

- Node.js 22.13+ (for the built-in SQLite integration tests), build command `node verify-release.mjs`.
- Deploy command `npx wrangler deploy`. Existing Cloudflare account and settings only; no new credentials or paid service is configured.
- Upload all source files together in one commit (including the entire `public/` directory and release checksums). Do not change the build command or edit individual hashes. No need to modify the old branches. Do not commit secrets.
- Cron trigger `* * * * *` is configured in `wrangler.toml`. Cloudflare can take time to propagate trigger changes. Two new tables are created automatically on the first scheduled invocation. The existing `device` and `alerts` tables remain untouched.
- The disabled `public/push-config.json` is intentional: it belongs to the obsolete hidden browser enrollment path. The actual working same-origin `/api/push/*` enrollment and service worker are preserved.

## Verify after deployment

1. Confirm the new build is active. In GRACEX, use Update to load version 2026.12.06.7.
2. Open Settings > Set up phone notifications. Enter the saved owner code. Check scanner & paper performance. Existing device registration should work without registering again. If not enrolled, register this phone with your chosen supported symbols.
3. Confirm the per-market timestamps become recent after a full watchlist rotation. The first valid closed candle is a baseline, not an alert. FX markets may be closed/stale; errors are not treated as signals. A feed error is retried on the next rotation.
4. Send a test notification to verify push delivery. Then close the app and verify delivery when a new strict strategy signal occurs. A successful test or push-provider acceptance does not prove a future market alert arrived. Inspect Worker logs/cron invocation history for CPU limits or other errors if scan timestamps do not advance.
5. Check public `/api/background-health` for coarse readiness. `monitoring` means a recent scanner record exists, not that every feed is live; `notifications` means a recent scanner record has a provider-accepted alert, not device receipt. Detailed status is authenticated.

## Scope and limits

Default watchlist remains BTCUSD, ETHUSD, EURUSD. Supported symbols: BTCUSD, ETHUSD, EURUSD, GBPUSD, SOLUSD, USDJPY, XRPUSD, AUDUSD. Up to five; one per minute in rotation. Analysis uses the exact core extracted from this release's embedded trading module, with default 15-minute strategy parameters, 1-hour confirmation and strict fresh EMA-cross signals. The local app may use other timeframes, settings, or modes; these are not synchronized. Historical replay uses up to 160 closed candles of recent data per timeframe, assumed strategy costs and a one-position cap. It is not live robot performance or a validated forecast. No background trade entry/exit management, local journal sync or adaptive learning is added.

The scanner avoids open, malformed or stale candles. Persistent atomic per-signal claims prioritize avoiding duplicate messages; uncertain delivery outcomes are not retried, so a failed or interrupted send can miss an alert. A new registration baselines the next candle. Scans continue following temporary feed errors. Provider availability, free-tier CPU and D1 limits, scheduling, and actual phone delivery need live verification. Do not upgrade to a paid plan without explicit approval. Existing manual test keeps its one-minute cooldown. The scanner only runs on the server and is not a financial recommendation.

To roll back, redeploy the previous known-good release with its original Wrangler configuration and confirm the cron trigger is removed (or explicitly set `crons=[]` on rollback). Keep the database and secrets; the two new tables are harmless and need not be deleted.
