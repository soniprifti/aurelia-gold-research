import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceTrailingStop, DEFAULT_MODEL, indicatorSeries, inspectLatestSetup, learnAureliaFeedback,
  learnStrategy, modelKey, recoveryDelay, replayPaperSignals, strategyBrief, timeframeModel,
  trendConfirmationMinimum, validModel, wilsonInterval,
} from "./aurelia.mjs";

const start = Date.UTC(2026, 0, 1);

test("staged trailing stops keep initial risk and never loosen for long or short positions", () => {
  const long = { side: "long", entry: 100, stop: 97, initialStop: 97, risk: 3, atrAtEntry: 2, bestPrice: 100 };
  const longBreakEven = advanceTrailingStop(long, 103);
  assert.equal(longBreakEven.stop, 100.1);
  assert.equal(longBreakEven.stopStage, "BREAK EVEN");
  const longTrail = advanceTrailingStop({ ...long, ...longBreakEven }, 105);
  assert.equal(longTrail.stop, 102);
  assert.equal(longTrail.stopStage, "TRAILING");
  const longPullback = advanceTrailingStop({ ...long, ...longTrail }, 104);
  assert.equal(longPullback.stop, longTrail.stop);
  assert.equal(longPullback.initialRisk, 3);
  assert.equal(longPullback.bestPrice, 105);

  const short = { side: "short", entry: 100, stop: 103, initialStop: 103, risk: 3, atrAtEntry: 2, bestPrice: 100 };
  const shortBreakEven = advanceTrailingStop(short, 97);
  assert.equal(shortBreakEven.stop, 99.9);
  const shortTrail = advanceTrailingStop({ ...short, ...shortBreakEven }, 95.5);
  assert.equal(shortTrail.stop, 98.5);
  const shortPullback = advanceTrailingStop({ ...short, ...shortTrail }, 96);
  assert.equal(shortPullback.stop, shortTrail.stop);
  assert.equal(shortPullback.initialRisk, 3);
  assert.equal(shortPullback.bestPrice, 95.5);
});

function bars(count, intervalMs, phase = 0) {
  let previous = 100;
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + i * 0.004 + 4 * Math.sin((i + phase) / 7);
    const open = previous;
    previous = close;
    return {
      openTime: new Date(start + i * intervalMs).toISOString(),
      open, high: Math.max(open, close) + 0.8, low: Math.min(open, close) - 0.8, close, isOpen: false,
    };
  });
}

test("model validation and paper identity include all selected indicators", () => {
  assert.equal(validModel(DEFAULT_MODEL), true);
  assert.equal(validModel({ ...DEFAULT_MODEL, slow: 2 }), false);
  assert.equal(validModel({ ...DEFAULT_MODEL, rewardRisk: 1.5 }), false);
  assert.notEqual(
    modelKey("BTCUSD", "15m", DEFAULT_MODEL),
    modelKey("BTCUSD", "15m", { ...DEFAULT_MODEL, useRsi: true }),
  );
});

test("choppy conditions do not qualify as a directional watch", () => {
  const flat = (count, interval) => Array.from({ length: count }, (_, i) => {
    const close = 100 + 0.01 * Math.sin(i * 1.7), prior = 100 + 0.01 * Math.sin((i - 1) * 1.7);
    return { openTime: new Date(start + i * interval).toISOString(), open: prior, high: 100.2, low: 99.8, close };
  });
  const result = inspectLatestSetup(flat(120, 15 * 60_000), flat(60, 60 * 60_000), DEFAULT_MODEL, "15m", "1h");
  assert.equal(result.watchSide, "none");
  assert.match(result.filterReason, /choppy|compressed|higher-timeframe/);
});

test("self-healing backoff grows and caps at two minutes", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 99].map(recoveryDelay), [5_000, 15_000, 30_000, 60_000, 120_000, 120_000]);
});

test("Trend watch uses a two-thirds confirmation quorum while strict entries stay fully filtered", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(trendConfirmationMinimum), [0, 1, 2, 2, 3]);
});

test("win-rate interval stays wide for small samples and is unavailable without closed trades", () => {
  const small = wilsonInterval(8, 10);
  const large = wilsonInterval(80, 100);
  assert.ok(small[0] < 0.8 && small[1] > 0.8);
  assert.ok(small[1] - small[0] > large[1] - large[0]);
  assert.equal(wilsonInterval(0, 0), null);
});

test("learning keeps train, validation, and final test windows separate", () => {
  const base = bars(320, 15 * 60_000), higher = bars(100, 60 * 60_000, 2);
  base.push({ ...base.at(-1), openTime: new Date(start + 320 * 15 * 60_000).toISOString(), isOpen: true });
  const result = learnStrategy(base, higher, {
    symbol: "BTCUSD", interval: "15m", higherInterval: "1h",
    indicators: { useMacd: false, useRsi: false, useHigherTimeframe: false, useBollinger: false },
  });
  assert.equal(result.bars, 320);
  assert.equal(result.splits.train[1], 192);
  assert.equal(result.splits.validation[0], 192);
  assert.equal(result.splits.test[0], 256);
  assert.ok(result.baseline.validation);
  assert.ok(result.baseline.test);
  assert.equal(validModel(result.params), true);
});

test("adaptive learner supports 1m candles with closed 5m confirmations", () => {
  const base = bars(320, 60_000), higher = bars(80, 5 * 60_000, 2);
  const result = learnStrategy(base, higher, {
    symbol: "BTCUSD", interval: "1m", higherInterval: "5m",
    indicators: { useMacd: false, useRsi: false, useHigherTimeframe: false, useBollinger: false },
  });
  assert.equal(result.bars, 320);
  assert.equal(result.higherBars, 80);
  assert.equal(result.splits.train[1], 192);
  assert.ok(result.baseline.validation);
});

test("live inspection ignores an unfinished candle and reports indicator context", () => {
  const base = bars(120, 15 * 60_000), higher = bars(40, 60 * 60_000);
  const closed = base.at(-1);
  base.push({ ...closed, openTime: new Date(start + 120 * 15 * 60_000).toISOString(), close: 900, high: 901, isOpen: true });
  const result = inspectLatestSetup(base, higher, DEFAULT_MODEL, "15m", "1h");
  assert.equal(result.lastClosedBar.close, closed.close);
  assert.ok(result.atr > 0);
  assert.equal(result.indicators.ema.startsWith("EMA 8/34"), true);
  assert.equal(result.confluence.selected, 2);
});

test("timeframe profiles and chart indicator series use the shared engine", () => {
  assert.equal(timeframeModel("1m").fast, 5);
  assert.equal(timeframeModel("4h").rewardRisk, 2.5);
  const rows = bars(48, 15 * 60_000).map((row, index) => ({ ...row, volume: index + 1 }));
  const series = indicatorSeries(rows, "15m", DEFAULT_MODEL);
  assert.equal(series.length, rows.length);
  assert.ok(Number.isFinite(series.at(-1).emaFast));
  assert.ok(Number.isFinite(series.at(-1).rsi));
  assert.ok(Number.isFinite(series.at(-1).vwap));
});

test("context feedback learns only automatic stop and target outcomes", () => {
  const robotTrade = (pnlR, exitReason = "TAKE PROFIT") => ({
    automatic: true, status: "CLOSED", interval: "5m", pnlR, exitReason,
    marketContext: { volatilityAtrPct: 0.5, trendStrength: 0.7, bias: "bullish" },
  });
  const feedback = learnAureliaFeedback([
    robotTrade(1), robotTrade(-1, "STOP LOSS"), robotTrade(1, "KILL SWITCH"),
    { ...robotTrade(1), automatic: false },
    { ...robotTrade(1), interval: "1h", marketContext: { volatilityAtrPct: null, trendStrength: null } },
  ]);
  assert.equal(feedback.trades, 3);
  assert.equal(feedback.byTimeframe["5m"].count, 2);
  assert.equal(feedback.regimes[1].volatilityBand, "unknown");
  assert.equal(feedback.regimes[1].trendBand, "unknown");
  assert.equal(feedback.regimes[0].count, 2);
});

test("strategy brief leaves invalidation pending when there is no active side", () => {
  const brief = strategyBrief({
    readout: { quality: { efficiency: 0.4 }, confluence: { aligned: 0, selected: 0 }, indicators: { higher: "higher timeframe unavailable", macd: "MACD neutral" } },
    lastClosedBar: { low: 100, high: 101 },
  }, { side: "none", aligned: 0, total: 5 }, "5m");
  assert.match(brief.line2, /invalidation level pending/);
  assert.doesNotMatch(brief.line2, /0\.00000/);
});

test("historical replay enters only on the candle after a closed-candle signal", () => {
  const interval = 15 * 60_000;
  const replayBars = (count, step, amplitude = 4) => Array.from({ length: count }, (_, i) => {
    const close = 100 + i * 0.01 + amplitude * Math.sin(i / 5);
    const prior = i ? 100 + (i - 1) * 0.01 + amplitude * Math.sin((i - 1) / 5) : close;
    const openTime = start + i * step;
    return {
      openTime: new Date(openTime).toISOString(), open: prior,
      high: Math.max(prior, close) + 0.1, low: Math.min(prior, close) - 0.1, close,
    };
  });
  const base = replayBars(240, interval);
  const higher = replayBars(80, 4 * interval, 2);
  base.push({ ...base.at(-1), openTime: new Date(start + base.length * interval).toISOString(), isOpen: true });
  const result = replayPaperSignals(base, higher, {
    interval: "15m", higherInterval: "1h", signalMode: "trend",
    model: { ...DEFAULT_MODEL, fast: 3, slow: 8, stopAtrMultiple: 1, rewardRisk: 2,
      useMacd: false, useRsi: false, useHigherTimeframe: false, useBollinger: false },
  });
  assert.equal(result.status, "ready");
  assert.ok(result.trades.length > 0);
  for (const trade of result.trades) {
    assert.ok(trade.openedAt > trade.signalAt);
    assert.equal(trade.entry, base.find(row => Date.parse(row.openTime) === trade.openedAt).open);
    assert.ok(["OPEN", "WIN", "BREAKEVEN", "LOSS"].includes(trade.result));
  }
  assert.equal(result.bars, 240);
  const closed = result.trades.filter(trade => trade.status === "CLOSED");
  assert.ok(closed.length > 0);
  assert.equal(result.cooldownUntil, Math.max(...closed.map(trade => trade.closedAt)) + 3 * interval);
});

test("historical replay classifies results within 0.05R as breakeven and excludes them from win rate", () => {
  const interval = 15 * 60_000;
  const base = Array.from({ length: 100 }, (_, i) => ({
    openTime: new Date(start + i * interval).toISOString(),
    open: 100.3, high: 100.4, low: 100.2, close: 100.3,
  }));
  const higher = bars(50, 4 * interval);
  const result = replayPaperSignals(base, higher, {
    interval: "15m", higherInterval: "1h", allowEntries: false,
    model: { ...DEFAULT_MODEL, fast: 3, slow: 8, stopAtrMultiple: 1, rewardRisk: 2 },
    initialPositions: [{
      side: "long", signalAt: start + 39 * interval, openedAt: start + 40 * interval,
      entry: 100, stop: 90, target: 200, risk: 10,
    }],
  });
  assert.equal(result.trades[0].result, "BREAKEVEN");
  assert.ok(Math.abs(result.trades[0].pnlR - 0.02) < 1e-9);
  assert.deepEqual(
    { wins: result.summary.wins, breakeven: result.summary.breakeven, losses: result.summary.losses, winRate: result.summary.winRate },
    { wins: 0, breakeven: 1, losses: 0, winRate: null },
  );
});

test("historical replay labels a profitable stop as a trailing stop", () => {
  const interval = 15 * 60_000;
  const base = Array.from({ length: 100 }, (_, i) => ({
    openTime: new Date(start + i * interval).toISOString(),
    open: 105, high: 106, low: 104.5, close: 105,
  }));
  base[50] = { ...base[50], low: 104 };
  const result = replayPaperSignals(base, bars(50, 4 * interval), {
    interval: "15m", higherInterval: "1h", allowEntries: false,
    model: { ...DEFAULT_MODEL, fast: 3, slow: 8, stopAtrMultiple: 1, rewardRisk: 2 },
    initialPositions: [{
      side: "long", signalAt: start + 39 * interval, openedAt: start + 40 * interval,
      entry: 100, stop: 104.25, target: 120, risk: 5, initialStop: 95,
      initialRisk: 5, stopStage: "TRAILING",
    }],
  });
  assert.equal(result.trades[0].exitReason, "TRAILING STOP");
  assert.ok(Math.abs(result.trades[0].pnlR - 0.83) < 1e-9);
});

test("replay resumes a saved cooldown and suppresses entries and signals until it expires", () => {
  const interval = 15 * 60_000;
  const base = bars(240, interval), higher = bars(80, 4 * interval, 2);
  const result = replayPaperSignals(base, higher, {
    interval: "15m", higherInterval: "1h", signalMode: "trend", cooldownUntil: start + 300 * interval,
    model: { ...DEFAULT_MODEL, fast: 3, slow: 8, stopAtrMultiple: 1, rewardRisk: 2,
      useMacd: false, useRsi: false, useHigherTimeframe: false, useBollinger: false },
  });
  assert.equal(result.cooldownUntil, start + 300 * interval);
  assert.deepEqual(result.trades, []);
  assert.deepEqual(result.signals, []);
  assert.equal(result.pending, null);
});

test("incremental replay resumes saved positions after the last processed candle", () => {
  const interval = 5 * 60_000;
  const base = Array.from({ length: 120 }, (_, i) => ({
    openTime: new Date(start + i * interval).toISOString(),
    open: 100, high: 101, low: 99, close: 100,
  }));
  const higher = Array.from({ length: 40 }, (_, i) => ({
    openTime: new Date(start + i * 15 * 60_000).toISOString(),
    open: 100, high: 101, low: 99, close: 100,
  }));
  base[111] = { ...base[111], high: 106 };
  const result = replayPaperSignals(base, higher, {
    interval: "5m", higherInterval: "15m", signalMode: "strict", allowEntries: false,
    fromTime: start + 110 * interval,
    initialPositions: [{
      side: "long", signalAt: start + 49 * interval, openedAt: start + 50 * interval,
      entry: 100, stop: 95, target: 105, risk: 5,
    }],
  });
  assert.equal(result.trades[0].exitReason, "TAKE PROFIT");
  assert.equal(result.trades[0].closedAt, start + 112 * interval);
  assert.deepEqual(result.openPositions, []);
  assert.equal(result.pending, null);
});
