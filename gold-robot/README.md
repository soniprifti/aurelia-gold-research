# GraceX Aurum: the gold robot (XAU/USD only, paper only)

Its own Cloudflare Worker (`gold-robot`), separate from GraceX. It reuses only GraceX's price feed (`cloud-feed.mjs`).

## What it does, every minute
Reads closed XAUUSD candles (1m, 4h, daily; last 120 of each) and runs three engines. Each keeps its own paper trade:
- **Rider**: buys in the first 15 minutes after a 4h candle closes above the last 4h swing high. Never sells short. Exit: the stop, or a daily change of character down (weeks).
- **Swing**: with the daily trend (up or down), trades a 4h break of structure the same way. Exit: the stop, or a 4h change of character against (days).
- **Friday**: buys Thursday 20:45 UTC, sells Friday 20:45 UTC (or on its stop, 1.5x the daily range).
Rider/Swing stop: past the last opposite 4h swing, at least one average 4h range. $0.30/oz cost on every result. Telegram alert on every open and close.

## Alerts and health
Gold alerts go to phones with GraceX phone alerts on (for all markets, or with XAUUSD in their filter) and to phones that tapped "Gold alerts" on the Aurum page.
If no gold prices arrive for 90 minutes while gold is open (Sunday 22:00 to Friday 21:00 UTC), one "robot paused" push goes out, and one "robot back" push when prices return (`gold_health`).
The Aurum panel shows each engine's live paper results next to the 22-year test (Rider 30% won, +0.38R a trade; Swing 37%, +0.09R; Friday 54%, +0.05R).
Tested and rejected (2026-12-13): letting Swing skip a buy while Rider holds one. It cut profit and the worst drop by the same third, no better than risking less.

## Where it runs
Inside GraceX's own Worker: its every-minute cron also runs the robot (`worker.mjs` scheduled → `gold-robot/worker.mjs` `run`), trades live in GraceX's D1 (`gold_trades`, `gold_log`),
the page is `/gold.html` (the Aurum chip beside Trinity), its data is `/api/gold`, and alerts go through GraceX push only to devices that tapped "Gold alerts" on the Aurum page (its own list, separate from crypto alerts; owner code required; tap opens the Aurum page).

## Test
`node --test gold-robot/engine.test.mjs` · replay on your own 1m CSV: `node gold-robot/backtest.mjs file.csv 2` (2 = file's UTC offset).
Results, the robot's own code on 22 years of 1m data (cost included, 0.5% risk per trade):
| | 2004-2015 | 2016-2025 |
|---|---|---|
| Rider | 110 trades, 32% won, +39.7R | 91 trades, 29% won, +36.8R |
| Swing | 269 trades, 38% won, +25.7R | 241 trades, 37% won, +22.0R |
| Friday | 426 trades, 54% won, +22.1R | 465 trades, 54% won, +19.6R |
| **Aurum** | **+43.7%, 10 of 12 years up** | **+39.2%, 7 of 10 years up** |

Rider was picked by walk-forward (each year 2010-2025 chosen from 24 rule sets using earlier years only). Swing was built on 2004-2015 and judged once on 2016-2025.
Friday is a published gold effect, tested on both periods. Most of Rider's gain comes from a few long rallies, and buy-heavy rules gain from gold's rise.
The earlier 1m robot lost -367R on the same data and was replaced. Keep it paper only until it also makes money live.
