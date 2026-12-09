# Gold robot (XAU/USD, paper only)

Its own Cloudflare Worker (`gold-robot`), separate from GraceX. It reuses only GraceX's price feed (`cloud-feed.mjs`).

## What it does, every minute
1. Reads closed XAUUSD candles: 1m, 4h and daily (last 120 of each).
2. **Opens a paper trade** in the first 15 minutes after a 4h candle closes, only when:
   - the daily structure has a trend (up or down), and
   - that 4h candle closed beyond the last 4h swing in the same direction (a break of structure).
   Stop: past the last opposite 4h swing, at least one average 4h range away.
3. **Closes** on the protective stop or a 4h change of character against. Trades usually last days.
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
Results, 22 years of 1m data (2004–2025, the robot's own code, cost included):
- Built on 2004–2015: 269 trades, 102 won, 167 lost, **+25.7R**, 7 of 12 years positive.
- Judged once on 2016–2025, never used while building: 241 trades, 90 won, 151 lost, **+21.8R**, 7 of 10 years positive.
- Worst drawdown about −18R; worst losing streak 12 trades. Buys made most of the gain (gold rose over the period).

The earlier 1m robot lost −367R on the same data and was replaced. Keep it paper only until it also makes money live.
