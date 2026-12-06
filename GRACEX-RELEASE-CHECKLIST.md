# GRACEX release candidate — review only

**Do not merge, deploy, incur costs, or alter live trading without separate explicit release approval.**

## Verified offline
- 93/93 Node tests pass with external fetch/socket calls blocked; 84/84 tests passed on the uploaded draft baseline. The candidate adds three storage-cutover tests and six local insights tests.
- 31/31 additional fixture/static checks pass, including four SQL migrations, preservation of an existing subscription, journal identity separation, duplicate protection, rollback, SQLite integrity, JavaScript syntax, unchanged history and service configuration, and valid 512×512 PNG.
- GRACEX engine, active imports, same-page event and window bridge identifiers, dashboard copy, mobile manifest, favicon and icon are rebranded. Existing cache/wire identifiers, notification event tags, disabled connector, old module shim, browser key fallback, historic classifications and current infrastructure names are deliberately retained for compatibility.
- Browser cutover is explicit, never automatically invoked; original values are preserved and conflicts stop activation. All legacy writers must be quiesced before changing namespaces. Confirm storage availability and check all tabs on actual devices.
- Local performance review uses aggregate-only paper data, no network, no provider credentials, and no order/risk-control interface. Future AI adapter input is prepared, not connected. Synthetic 5,000-entry journal: 30 runs, median 2.84 ms, p95 3.61 ms, max 4.65 ms. Not a browser or live benchmark.
- Historical results JSON, PNG, backtest script, SQL migrations and live Worker config remain byte-for-byte unchanged.

## Unresolved / release gates
- Full interactive browser/PWA test blocked by browser administrator policy when loading the local site. Static preview is actual markup with scripts disabled, not proof of working navigation or chart behavior.
- Verify stale tabs/cached assets, service worker update, notifications and deduplication on real devices; existing protocol/tag retained until compatibility is established.
- Database tests use local SQLite and mocked Worker endpoints only; no D1 data or live journal was accessed. Backup and verify actual D1 before a cutover. Do not remove legacy keys or historical data yet.
- Security review is preliminary, not a penetration test. The legacy Worker accepts subscription endpoint identity as a fallback for journal access; validate ownership proof, token binding, rate limiting and request limits before relying on it. CORS is not authentication. Do not change authorization blindly without client compatibility tests. Audit secrets in an authorized environment; do not expose values.
- Complete external dependency inventory and confirm Pages base path, Worker/D1 identity, VAPID subject, GitHub workflow triggers and deployment/rollback ordering. Current service configuration is unchanged. Renaming public endpoints requires a separately approved coordinated cutover.
- Finish full browser and accessibility/performance tests, provider security/evaluation and explicit cost budget if any future external AI is enabled. Use server-side credentials only; no provider key in browser code.
- Candidate ZIP is the authoritative local package until GitHub blob hashes and draft branch contents match it. Never treat partially synchronized commits as the full candidate.

## Decision
NOT READY FOR PRODUCTION RELEASE. The main-branch workflow can deploy the Worker and apply remote migrations, so merging is a deployment-sensitive action. Keep PR in draft and verify all gates first.
