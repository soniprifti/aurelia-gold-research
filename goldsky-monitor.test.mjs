import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceState, computeEvents, CONFIG, emptyState, parseCandles, quoteIsFresh,
} from "./goldsky-monitor.mjs";

const start = Date.UTC(2026, 0, 1);
const baseStep = 5 * 60_000;
const higherStep = 15 * 60_000;

function risingBars(count, step, now = Date.UTC(2027, 0, 1)) {
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + i + 0.01 * i * i;
    const openTime = start + i * step;
    return {
      openTime, closeTime: openTime + step,
      open: close - 0.2, high: close + 1, low: close - 1, close,
    };
  }).filter(row => row.closeTime <= now);
}

test("BiQuote candles are validated, closed-only, and sorted oldest first", () => {
  const now = Date.UTC(2026, 1, 1);
  const result = parseCandles([
    { openTime: "2026-01-01T00:15:00Z", open: 101, high: 103, low: 100, close: 102 },
    { openTime: "2026-01-01T00:00:00Z", open: 100, high: 102, low: 99, close: 101 },
    { openTime: "2026-01-01T00:30:00Z", open: 102, high: 103, low: 101, close: 102, isOpen: true },
    { openTime: "bad", open: 1, high: 2, low: 1, close: 2 },
  ], "15m", now);
  assert.equal(result.length, 2);
  assert.equal(result[0].open, 100);
  assert.equal(result[1].close, 102);
});

test("Goldsky defaults match the 5m chart and retain the 8/14/9 MACD filter", () => {
  assert.equal(CONFIG.symbol, "BTCUSD");
  assert.equal(CONFIG.timeframe, "5m");
  assert.equal(CONFIG.higherTimeframe, "15m");
  assert.equal(CONFIG.useHigherTimeframeFilter, false);
  assert.deepEqual([CONFIG.temaLength, CONFIG.macdFast, CONFIG.macdSlow, CONFIG.macdSignal], [8, 8, 14, 9]);
});

test("signal rules use closed 5m candles with the 20% scenario target", () => {
  const base = risingBars(180, baseStep), higher = risingBars(100, higherStep);
  const result = computeEvents(base, higher, emptyState());
  const buy = result.events.find(event => event.side === "BUY");
  assert.ok(buy);
  assert.equal(buy.take_profit_pct, 20);
  assert.ok(Math.abs(buy.take_profit_price - buy.price * 1.2) < 1e-9);
  assert.ok(buy.stop_loss_price < buy.price);
});

test("same-candle stop and target ambiguity resolves to a stop", () => {
  const base = risingBars(180, baseStep), higher = risingBars(100, higherStep);
  const first = computeEvents(base, higher, emptyState());
  const buy = first.events.find(event => event.side === "BUY");
  const index = base.findIndex(row => row.openTime === buy.timestamp_ms);
  const next = {
    openTime: base[index].openTime + baseStep, closeTime: base[index].closeTime + baseStep,
    open: buy.price, high: buy.take_profit_price + 1, low: buy.stop_loss_price - 1, close: buy.price,
  };
  const result = computeEvents([...base.slice(0, index + 1), next], higher, {
    ...emptyState(), last_processed_ms: buy.timestamp_ms, in_position: true,
    entry_price: buy.price, stop_loss_price: buy.stop_loss_price, take_profit_price: buy.take_profit_price,
  });
  assert.equal(result.events[0].trigger, "stop_loss");
  assert.equal(result.events[0].both_levels_touched, true);
});

test("state advances once and persists only new model events", () => {
  const base = risingBars(180, baseStep), higher = risingBars(100, higherStep);
  const first = advanceState(emptyState(), base, higher);
  const repeated = advanceState(first, base, higher);
  assert.ok(first.events.length > 0);
  assert.deepEqual(repeated.events, first.events);
  assert.equal(repeated.last_processed_ms, base.at(-1).openTime);
  assert.equal(first.version, 2);
});

test("BTC quotes need a fresh timestamp and open market", () => {
  const now = Date.now();
  const quote = { mid: 100, timestamp: new Date(now).toISOString(), quoteAgeSeconds: 1, marketState: "open" };
  assert.equal(quoteIsFresh(quote, now), true);
  assert.equal(quoteIsFresh({ ...quote, marketState: "closed" }, now), false);
  assert.equal(quoteIsFresh({ ...quote, quoteAgeSeconds: 120 }, now), false);
});
