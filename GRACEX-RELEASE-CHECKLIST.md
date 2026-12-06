# GRACEX release candidate — review only

**Do not merge, deploy, incur costs, or alter live trading without separate explicit release approval.**

## Verified offline
- 101/101 Node tests pass with external fetch/socket calls blocked; 84/84 tests passed on the uploaded draft baseline. The security revision adds eight targeted authorization/request-validation tests on top of the 93-test release candidate. Actual SQLite subscription ownership guards also passed fixture tests.
- 31/31 additional fixture/static checks pass, including four SQL migrations, preservation of an existing subscription, journal identity separation, duplicate protection, rollback, SQLite integrity, JavaScript syntax, unchanged history and service configuration, and valid 512×512 PNG.
- GRACEX engine, active imports, same-page event and window bridge identifiers, dashboard copy, mobile manifest, favicon and icon are rebranded. Existing cache/wire identifiers, notification event tags, disabled connector, old module shim, browser key fallback, historic classifications and current infrastructure names are deliberately retained for compatibility.
- Browser cutover is explicit, never automatically invoked; original values are preserved and conflicts stop activation. All legacy writers must be quiesced before changing namespaces. Confirm storage availability and check all tabs on actual devices.
- Local performance review uses aggregate-only paper data, no network, no provider credentials, and no order/risk-control interface. Future AI adapter input is prepared, not connected. Synthetic 5,000-entry journal: 30 runs, median 2.84 ms, p95 3.61 ms, max 4.65 ms. Not a browser or live benchmark.
- Historical results JSON, PNG, backtest script, SQL migrations and live Worker config remain byte-for-byte unchanged.

## Unresolved / release gates
- Full interactive browser/PWA test blocked by browser administrator policy when loading the local site. Static preview is actual markup with scripts disabled, not proof of working navigation or chart behavior.
- Verify stale tabs/cached assets, service worker update, notifications and deduplication on real devices; existing protocol/tag retained until compatibility is established.
- Database tests use local SQLite and mocked Worker endpoints only; no D1 data or live journal was accessed. Backup and verify actual D1 before a cutover. Do not remove legacy keys or historical data yet.
- Security revision requires the journal token for journal and subscription operations, scopes event reads and deletes to the bound journal, prevents existing subscriptions from being reassigned, and bounds JSON request size to 1 MiB. Existing legacy/unbound subscriptions cannot be claimed automatically: verify ownership and migrate these rows under a controlled recovery procedure before release. New-subscription ownership proof, rate limiting, retry/idempotency and live client compatibility remain unverified. CORS is not authentication. Audit secrets in an authorized environment; do not expose values. This is not a penetration test.
- Complete external dependency inventory and confirm Pages base path, Worker/D1 identity, VAPID subject, GitHub workflow triggers and deployment/rollback ordering. Current service configuration is unchanged. Renaming public endpoints requires a separately approved coordinated cutover.
- Finish full browser and accessibility/performance tests, provider security/evaluation and explicit cost budget if any future external AI is enabled. Use server-side credentials only; no provider key in browser code.
- Candidate ZIP is the authoritative local package until GitHub blob hashes and draft branch contents match it. Never treat partially synchronized commits as the full candidate.

## Decision
NOT READY FOR PRODUCTION RELEASE. The main-branch workflow can deploy the Worker and apply remote migrations, so merging is a deployment-sensitive action. Keep PR in draft and verify all gates first.

## Journal recovery preflight (next revision)
- 107/107 offline Node tests passed, including six new browser identity fixture tests. Existing valid tokens are retained; invalid or unpersistable tokens stop server backup rather than silently creating a transient identity. Multiple-tab initialization remains a real-browser test requirement; the localStorage operations are not atomic across tabs.
- `tools/journal-preflight.sql` returns aggregate counts only, verified on a synthetic SQLite database in query-only mode with unchanged contents. Run it on an authorized backup, not as a migration. Structurally bound does not prove ownership. Journal-only histories may legitimately have no subscription.
- If legacy or malformed bindings exist, stop cutover. Preserve the backup and local journal; verify each owner using an independently authenticated recovery process. Never infer ownership from an endpoint or automatically merge journals. No live recovery is implemented or authorized by this checklist.
