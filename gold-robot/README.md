# Gold robot (XAU/USD, paper only)

Its own Cloudflare Worker (`gold-robot`), separate from GraceX. It reuses only GraceX's price feed (`cloud-feed.mjs`).

## What it does, every minute
1. Reads closed XAUUSD candles: 1m, 4h and daily (last 120 of each).
2. **Buys (paper)** in the first 15 minutes after a 4h candle closes above the last 4h swing high (a break of structure up). It never sells short.
   Stop: below the last 4h swing low, at least one average 4h range away.
3. **Closes** on the protective stop, or when a daily candle closes with a change of character down. Trades usually last weeks.
4. Every result has $0.30/oz cost taken off. One trade at a time. Telegram alert on open and close.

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
How the rules were chosen (22 years of 1m data, cost included): 24 rule sets (daily filter on/off, stop size, three exits, buys only or both).
For each year 2010-2025, the set with the best result on all earlier years only was traded blind that year: +89.6R, 168 trades, 12 of 16 years positive.
Every year picked "buys only, daily change-of-character exit". The robot's own code with these rules: 2010-2025 153 trades, 45 won, 108 lost, **+71.0R**; 2004-2009 +5.7R.
Worst drawdown about -11R; worst losing streak 11. Most of the gain comes from a few long gold rallies: without its 10 best trades it is about flat.
Buys only means it bets on gold rising: in a long gold bear market it will keep losing small amounts. Re-run the walk-forward each January with the new year added.

The earlier 1m robot lost -367R on the same data and was replaced. Keep it paper only until it also makes money live.
