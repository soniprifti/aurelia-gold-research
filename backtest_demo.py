"""Educational daily gold MA backtest; writes dashboard JSON and a chart."""
from datetime import datetime, timezone
import json
import math
import sys

import pandas as pd
import yfinance as yf
import vectorbt as vbt
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

TICKER = "GC=F"
START = "2015-01-01"
TRAIN_FRACTION = 0.70
FEES = 0.0005
SLIPPAGE = 0.0005
INIT_CASH = 10_000
FASTS = range(5, 55, 5)
SLOWS = range(20, 210, 10)
MIN_TRADES = 5


def load_prices():
    data = yf.download(TICKER, start=START, auto_adjust=True, progress=False)
    if data is None or data.empty:
        sys.exit("No data downloaded. Check the market-data provider or network.")
    close = data["Close"]
    if isinstance(close, pd.DataFrame):
        close = close.iloc[:, 0]
    close = close.dropna().astype(float)
    close.index = pd.to_datetime(close.index).tz_localize(None)
    close.name = "close"
    return close


def cross_signals(prices, fast_w, slow_w):
    fast = prices.rolling(fast_w).mean()
    slow = prices.rolling(slow_w).mean()
    entries = (fast > slow) & (fast.shift(1) <= slow.shift(1))
    exits = (fast < slow) & (fast.shift(1) >= slow.shift(1))
    return entries, exits


def make_portfolio(prices, entries, exits):
    return vbt.Portfolio.from_signals(
        prices, entries, exits,
        init_cash=INIT_CASH, fees=FEES, slippage=SLIPPAGE, freq="1D",
    )


def find_best_pair(train):
    pairs = [(fast, slow) for fast in FASTS for slow in SLOWS if fast < slow]
    entries, exits = {}, {}
    for pair in pairs:
        entries[pair], exits[pair] = cross_signals(train, *pair)
    entries, exits = pd.DataFrame(entries), pd.DataFrame(exits)
    entries.columns.names = ["fast", "slow"]
    exits.columns.names = ["fast", "slow"]
    portfolio = make_portfolio(train, entries, exits)
    sharpe = portfolio.sharpe_ratio()
    trades = portfolio.trades.count()
    sharpe = sharpe.where(trades >= MIN_TRADES)
    if sharpe.dropna().empty:
        sys.exit("No MA pair produced enough training trades.")
    return sharpe.idxmax(), len(pairs)


def evaluate(close, fast_w, slow_w, start, end):
    entries, exits = cross_signals(close, fast_w, slow_w)
    segment = close.iloc[start:end]
    portfolio = make_portfolio(segment, entries.iloc[start:end], exits.iloc[start:end])
    buy_hold = segment.iloc[-1] / segment.iloc[0] - 1
    return {
        "strategy_return_pct": float(portfolio.total_return()) * 100,
        "buy_and_hold_pct": float(buy_hold) * 100,
        "sharpe": float(portfolio.sharpe_ratio()),
        "max_drawdown_pct": float(portfolio.max_drawdown()) * 100,
        "trades": int(portfolio.trades.count()),
    }


def finite_number(value):
    number = float(value)
    return round(number, 6) if math.isfinite(number) else None


def main():
    close = load_prices()
    count = len(close)
    if count < 500:
        sys.exit("Not enough daily data to run the demo.")

    split = int(count * TRAIN_FRACTION)
    train = close.iloc[:split]
    (fast_w, slow_w), pair_count = find_best_pair(train)
    train_stats = evaluate(close, fast_w, slow_w, 0, split)
    test_stats = evaluate(close, fast_w, slow_w, split, count)

    entries, exits = cross_signals(close, fast_w, slow_w)
    full_portfolio = make_portfolio(close, entries, exits)
    equity = full_portfolio.value()
    hold = close / close.iloc[0] * INIT_CASH

    positions = list(range(0, count, 5))
    if positions[-1] != count - 1:
        positions.append(count - 1)
    curve = [
        {
            "date": close.index[i].date().isoformat(),
            "strategy": finite_number(equity.iloc[i]),
            "buy_hold": finite_number(hold.iloc[i]),
        }
        for i in positions
    ]

    fig, ax = plt.subplots(figsize=(10, 5))
    ax.plot(equity.index, equity.values, label=f"MA {fast_w}/{slow_w} strategy")
    ax.plot(hold.index, hold.values, label="Buy & hold", alpha=0.7)
    ax.axvline(close.index[split], linestyle="--", color="gray", label="Test starts")
    ax.set_title("Gold MA crossover: training vs unseen test")
    ax.set_ylabel("Equity (starting at $10,000)")
    ax.legend()
    fig.tight_layout()
    fig.savefig("results.png", dpi=120)
    plt.close(fig)

    results = {
        "updated_utc": datetime.now(timezone.utc).isoformat(),
        "ticker": TICKER,
        "data_start": close.index[0].date().isoformat(),
        "data_end": close.index[-1].date().isoformat(),
        "data_points": count,
        "train_start": train.index[0].date().isoformat(),
        "train_end": train.index[-1].date().isoformat(),
        "test_start": close.index[split].date().isoformat(),
        "best_pair": {"fast": int(fast_w), "slow": int(slow_w)},
        "pairs_tested": pair_count,
        "train": train_stats,
        "test": test_stats,
        "curve": curve,
        "assumptions": {"fees_pct": FEES * 100, "slippage_pct": SLIPPAGE * 100, "starting_cash": INIT_CASH},
        "data_source": "Yahoo Finance via yfinance; GC=F continuous futures series",
        "warning": "Educational simulation only; not live trading or financial advice.",
    }
    with open("results.json.tmp", "w", encoding="utf-8") as file:
        json.dump(results, file, indent=2, allow_nan=False)
        file.write("\n")
    import os
    os.replace("results.json.tmp", "results.json")

    print(f"Gold ({TICKER}): {results['data_start']} to {results['data_end']}, {count} daily bars")
    print(f"Training: {results['train_start']} to {results['train_end']}")
    print(f"Unseen test: {results['test_start']} to {results['data_end']}")
    print(f"Best training-only rule: {fast_w}/{slow_w} ({pair_count} pairs searched)")
    print(pd.DataFrame({"Train": train_stats, "Test (unseen)": test_stats}).T.round(2).to_string())
    print("\nSaved results.json and results.png")
    print("Historical simulation only. Paper trade before considering real-money use.")


if __name__ == "__main__":
    main()
