# GRACEX market data upgrade — isolated review
Status: foundation only; do not deploy or merge until the concurrent GRACEX release is verified and this branch is rebased. No changes to the robot, strategies, alert subscriptions, manual accounts, release manifest or live deployment.

## Architecture
- One internal venue + instrument + quote + market-type identity. Display familiar pair names in GRACEX; preserve provenance, source switching notices and required attribution. Never concatenate prices from different venues as one continuous history.
- Existing market-feed.mjs remains unchanged. Integrate the new history-core.mjs after reviewing its contracts and testing the current release. Use the existing catalog as initial discovery; add approved sources incrementally. Maintain active and delisted instruments separately.
- Central background streaming collector with heartbeat, reconnect/backoff, sequence checks where provided, deduplication, and REST reconciliation. The existing minute scanner continues until a shadow comparison proves the replacement. No real order endpoints.
- Historical archive import outside the request worker; validate UTC timestamps, OHLCV, checksums, completeness and source rights. Incremental chunk imports, restart checkpoints and no synthetic candles. Mark unavailable ranges explicitly, including no-trade periods where known.
- Store compressed monthly or daily chunks in a separately provisioned object store, with index/coverage metadata in a separate database or table namespace. No paid resource activation without owner approval. Load history by viewport and paginate before the oldest visible timestamp; cache and prefetch bounded windows.
- Use verified closed candles for robot, TrendWave and backtesting; distinguish open candles visually. Backtests must use as-of data, fees/slippage and no lookahead. Charts can use open candles but not trigger confirmed signals from them.
- Charts: GRACEX-only primary branding; select renderer and satisfy its exact attribution obligations in a permitted location. Do not remove required attribution.
- Licensing gate: public availability does not authorize redistribution. Do not enable external archives or feeds for shared/commercial use until rights are verified; Binance public-data terms prohibit commercial use absent agreement. Kraken published archives are a candidate, not approval. Do not scrape TradingView.
- Start within verified free allowances; no commitment to unlimited free hosting or all worldwide instruments. Estimate storage and request cost before enabling bulk imports.

## Acceptance gates
1. Catalog discovery, distinct spot/futures instruments, delisting and duplicate symbols.
2. Archive/live boundary and gaps, stale/offline state, no silent venue mixing.
3. Pagination and mobile chart performance; no invented prices or signals.
4. Shadow compare closed candles and signal behavior against existing robot; preserve shared history and personal manual records and notifications.
5. Licensing and cost review; tests and staging deployment; rebase with latest release; owner-controlled production release with rollback.
