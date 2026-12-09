# GraceX Aurum: the gold robot (XAU/USD only, paper only)

Its own Cloudflare Worker (`gold-robot`), separate from GraceX. It reuses only GraceX's price feed (`cloud-feed.mjs`).

## What it does, every minute
Reads closed XAUUSD candles (1m, 4h, daily; last 120 of each) and runs three engines. Each keeps its own paper trade:
- **Rider**: buys in the first 15 minutes after a 4h candle closes above the last 4h swing high. Never sells short. Exit: the stop, or a daily change of character down (weeks).
- **Swing**: with the daily trend (up or down), trades a 4h break of structure the same way. Exit: the stop, or a 4h change of character against (days).
- **Friday**: buys Thursday 20:45 UTC, sells Friday 20:45 UTC (or on its stop, 1.5x the daily range).
Rider/Swing stop: past the last opposite 4h swing, at least one average 4h range. $0.30/oz cost on every result. Telegram alert on every open and close.

`GET /status` returns open trade, closed trades, wins and total R.

## Deploy (from the repo root)
```
cd gold-robot
npx wrangler d1 create gold-robot          # paste the id into wrangler.toml
npx wrangler deploy
npx wrangler secret put TELEGRAM_TOKEN      # optional: bot token from @BotFather
npx wrangler secret put TELEGRAM_CHAT       # optional: your chat or channel id
```
First check the feed has gold: `curl "https://biquote.io/api/XAUUSD/ohlc?interval=1m&limit=5"`.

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
