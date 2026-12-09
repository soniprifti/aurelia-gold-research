# Gold robot (XAU/USD, paper only)

Its own Cloudflare Worker (`gold-robot`), separate from GraceX. It reuses only GraceX's price feed (`cloud-feed.mjs`).

## What it does, every minute
1. Reads closed XAUUSD candles: 1m, 15m, 1h, 4h (last 120 of each).
2. **Opens a paper trade** only when all agree:
   - 4h and 1h structure point the same way,
   - price is in the 1h discount (buys) or premium (sells),
   - London/New York hours (07:00–17:00 UTC),
   - the 1m just changed character in that direction,
   - at least 1R of room to the next level (yesterday high/low, Asia high/low, $25 round numbers).
   Stop: past the 1m/15m swing, at least 1.2x the 15m range.
3. **Closes** on: protective stop, a 15m change of character against, or the New York close (21:00 UTC).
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
On 100,000 real 1m candles (28 Aug–9 Dec 2026, broker UTC+2): 36 trades, 22% won, +5.8R after cost. Small sample: not proof.
On all of 2021 (354,405 1m candles, broker day starts at the New York close: `node gold-robot/backtest.mjs file.csv ny`): 187 trades, 23% won, **−12.6R after cost** (+9.4R before cost); 5 of 12 months positive, and one month (Nov, +27R) carries most of the gain. **Not proven: keep it paper only.**
