# Trinity v2 research (on hold)

Status: parked on 2026-12-09. Not built, not deployed. Pick up another day.

## Why
Trinity as deployed (PR #30) loses after cost: 861 trades in 12 months, 47.2% wins, -0.146R per trade, PF 0.80 (0.2% cost).
The SOL short the user saw was skipped (news block: Fed Funds Rate; Confirm 2/8; 4h not aligned) but the chart drew it as "Exit Hit".

## What was tested
`research.mjs`: 576 configs. Tune on fills before 2026-09-09, frozen test on the last 90 days (run once).
Grid: Wave frames {15m,30m,1h,5m | 15m,30m,1h | 30m,1h} x ADX {25,30} x Confirm {8, >=6} x min stop {0, 0.5%, 1%, 1.5%}
x entry distance {0.1, 0.3 ATR} x exit {nearest 1:1, 2R, 3R, half at 1R + 3R, Supertrend trail, half at 1R + trail}.
Max 4 open, 1 per coin, 0.2% cost (also 2x). News filter off; 1m approximated by 5m.

Full output: `research.txt` (top 15), `research.json` (all 576).

## Best candidate: Trinity v2
Wave on 30m + 1h only, ADX >= 25, Confirm 8/8 (or 7/8 if only 4h misses), entry within 0.1 ATR,
min stop 1.5% (optional), exit = trail stop on the Wave timeframe's Supertrend line, close on flip.

| | Trades | Win | Exp | PF | Max DD | 2x cost |
|---|---|---|---|---|---|---|
| Tune (~10 months) | 196 | 36.7% | +0.216R | 1.54 | | +0.150R |
| Test (last 90 days) | 48 | 31.3% | +0.292R | 1.60 | 10.6R | +0.232R |

Neighbours (30m+1h, ADX 25, Confirm 8, trail) are all positive in the test: +0.235R to +0.304R.
Fixed 3R targets looked as good in tune but lost in the test (-0.08R to -0.16R): rejected.

Caveats: 576 trials (overfitting risk), only ~50 test trades, news filter off, 1m = 5m, no slippage.
Rough scale: ~20 trades/month, so about +4R to +6R/month on paper (e.g. £100 account at 1% risk: ~£104-£106).

## Next steps when resumed
1. Implement v2 in `install-source/scanners/trinity.js` (robot + chart share it) with tests.
2. Skipped-signal notification with the reason.
3. Chart: show skipped signals faded ("Skipped - would have hit"), not "Exit Hit".
4. News fetch: send a User-Agent, record HTTP status.
5. PR to gracex-release, paper only. Do not deploy until the user approves. Paper-run 4-8 weeks, judge on 50+ live trades.

## Reproduce
```
node research/trinity-v2/fetch-history.mjs /path/to/hw     # Coinbase 5m/15m/1h, 30 coins, ~455 MB, not committed
node research/trinity-v2/research.mjs /path/to/hw > research.txt
```
