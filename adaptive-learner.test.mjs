import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_MODEL, inspectLatestSetup, learnStrategy, modelKey, recoveryDelay, validModel,
} from "./adaptive-learner.mjs";

const start = Date.UTC(2026, 0, 1);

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
  assert.notEqual(
    modelKey("BTCUSD", "15m", DEFAULT_MODEL),
    modelKey("BTCUSD", "15m", { ...DEFAULT_MODEL, useRsi: true }),
  );
});

test("self-healing backoff grows and caps at two minutes", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 99].map(recoveryDelay), [5_000, 15_000, 30_000, 60_000, 120_000, 120_000]);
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
