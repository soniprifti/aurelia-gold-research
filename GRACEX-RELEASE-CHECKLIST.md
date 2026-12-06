# GRACEX release gates — draft only

Do not merge, deploy, incur costs, or touch live trading systems without further explicit owner approval. This document is not a release authorization.

## Verified work
- Mobile manifest and fallback notification text: prior offline service-worker suite, 4/4 passed.
- Dashboard and engine display strings: 39 replacements, Git tree scope checked; runtime regression outstanding.
- Browser storage migration utility: 13 discovered keys, eight offline fixture tests passed. Exact tested source and test Git hashes verified before commit. Utility is intentionally not invoked by the running application.
- Original image assets inspected: historical results chart contains no old brand; original mobile icon is an A. Editable GX SVG candidate is included. PNG replacement remains blocked by checksum mismatch; current app icon is not replaced.

## Required before approval
- [ ] Run the complete Node test baseline and candidate suites from pinned commits, offline with external network and production credentials disabled. Compare actual pass/fail output. Expected commands include node --test *.test.mjs (inspect network dependencies first).
- [ ] Verify desktop and mobile layouts, navigation, kill switch, signal mode, journal, worker and PWA lifecycle with synthetic inputs.
- [ ] Replace PNG icon with checksum-verified GX raster and test maskable / Apple touch / notification icons. Keep historical results intact.
- [ ] Inventory legacy engine module path, exports, feedback function, app events and window bridge functions. Migrate together with cache compatibility and a tested rollback, not as a blind text replacement.
- [ ] Test storage copy against all 13 old keys with controlled old-tab shutdown; resolve conflicts without selecting a risk or journal value automatically; verify journal identity and data. Switch all consumers atomically after migration succeeds. Do not delete originals until separate cleanup approval and retention/rollback checks. Do not expose stored tokens or journal content.
- [ ] Verify notification tag/deduplication, old/new page and worker protocol compatibility, and existing subscription identity. Preserve in-flight event IDs. Test stale tabs and cached bundles.
- [ ] Prepare coordinated infrastructure change: existing Pages path, Cloudflare worker address, D1 binding/database identity, VAPID subject and allowed origin, workflow filters and release ordering. Do not rename/provision remotely or change secrets. Repository and Cloudflare admin capability and external dependencies still require verification.
- [ ] Audit all tracked files and built output again; distinguish visible brand, compatibility identifiers, historical data and Git history. Document explicit retirement gates for each legacy reference.
- [ ] Verify identical signal/risk/backtest behavior before considering AI features. Any AI integration must be analysis-only with mock responses, not live execution or paid calls; obtain further approval before enabling an external API.

## Release decision
NOT READY TO MERGE. The main branch deploy workflow can apply remote D1 migrations and deploy the push worker. Full regression and external integration checks have not run. Offline runner cannot clone the repo because GitHub DNS/network is unavailable in that environment. Use a complete checksum-verifiable source archive for offline execution; do not run deployment workflows to substitute for tests.
