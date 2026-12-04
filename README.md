# Aurelia Gold Research Dashboard

This repository publishes a research dashboard and runs the historical gold backtest on weekday mornings (UTC). The workflow can also be started manually from the GitHub Actions tab.

The live market desk lists active crypto and forex instruments reported by BiQuote, grouped into subcategories. It reads timestamped quotes and candles directly from the provider, refreshes quotes about every 10 seconds, and analyzes closed candles at 15-minute, 1-hour, or 4-hour intervals. Prices identify their feed source; instruments may be broker/CFD quotes and the list is not every venue or every global pair.

Analysis is a transparent heuristic: TEMA slope and MACD alignment with a higher-timeframe filter, a configurable ATR(14) stop, and a configurable reward/risk target (default 1.5 ATR / 2R). A user can inspect a long or short scenario when there is no aligned signal. The paper journal is saved in that visitor's browser only; it is not shared across devices or users. It can update while the page is open, but quote polling can miss brief level touches. Returns exclude commissions and slippage.

The Goldsky BTC monitor now runs inside the page from BiQuote aggregate BTCUSDT candles. It keeps the alert-only 15-minute TEMA/MACD rules, 4-hour trend filter, 1.5 × ATR(14) stop, and +20% scenario target. Recent model state/events are saved in that browser. It refreshes while the tab is open; closing the tab pauses it. No Worker URL, Cloudflare account, Telegram connection, or brokerage access is needed. The separate Worker in `outputs/goldsky-bot/` is an optional server-scheduled alternative, not a requirement for this page.

This is a paper-analysis tool only. It does not connect to a brokerage account or place real orders, and its signals are not forecasts or financial advice. Market data may be delayed, stale, unavailable, or supplied by a broker feed. The gold backtest can also be delayed if Yahoo Finance or GitHub Actions is unavailable; the page keeps the last successful result.

The repository is public so the GitHub Pages site can be hosted. Anyone can view or copy the source, but only the repository owner can publish direct changes. The market desk uses a public read-only data feed and needs no data key. Do not add passwords, API keys, personal data, or brokerage credentials here.
