import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceState, computeEvents, CONFIG, emptyState, pairGoldskyTrades, parseCandles, quoteIsFresh,
} from "./goldsky-monitor.mjs";
import { DEFAULT_MODEL, replayPaperSignals } from "./adaptive-learner.mjs";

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

test("shared monitor uses Aurelia's baseline model and risk settings", () => {
  assert.equal(CONFIG.symbol, "BTCUSD");
  assert.equal(CONFIG.timeframe, "5m");
  assert.equal(CONFIG.higherTimeframe, "15m");
  assert.equal(CONFIG.signalMode, "trend");
  assert.deepEqual(CONFIG.model, { ...DEFAULT_MODEL, stopAtrMultiple: 1.5, rewardRisk: 2 });
});

test("shared monitor entries match the shared replay and ATR/R risk levels", () => {
  const base = risingBars(180, baseStep), higher = risingBars(100, higherStep);
  const result = computeEvents(base, higher, emptyState());
  const direct = replayPaperSignals(base.map(row => ({ ...row, openTime: new Date(row.openTime).toISOString() })),
    higher.map(row => ({ ...row, openTime: new Date(row.openTime).toISOString() })), {
      interval: "5m", higherInterval: "15m", signalMode: CONFIG.signalMode, model: CONFIG.model, maxOpenPositions: 1,
    });
  const entry = result.events.find(event => event.kind === "ENTRY");
  assert.ok(entry);
  assert.equal(entry.timestamp_ms, direct.trades[0].openedAt);
  assert.ok(entry.stop_loss_price < entry.price);
  assert.ok(Math.abs(entry.take_profit_price - (entry.price + (entry.price - entry.stop_loss_price) * 2)) < 1e-9);
});

test("same-candle stop and target ambiguity resolves to a stop", () => {
  const base = risingBars(180, baseStep), higher = risingBars(100, higherStep);
  const first = computeEvents(base, higher, emptyState());
  const entry = first.events.find(event => event.kind === "ENTRY" && event.direction === "long");
  const index = base.findIndex(row => row.openTime === entry.timestamp_ms);
  const next = {
    openTime: base[index].openTime + baseStep, closeTime: base[index].closeTime + baseStep,
    open: entry.price, high: entry.take_profit_price + 1, low: entry.stop_loss_price - 1, close: entry.price,
  };
  const result = computeEvents([...base.slice(0, index + 1), next], higher, {
    ...emptyState(), last_processed_ms: entry.timestamp_ms, in_position: true,
    position: {
      side: "long", signalAt: entry.timestamp_ms - baseStep, openedAt: entry.timestamp_ms,
      entry: entry.price, stop: entry.stop_loss_price, target: entry.take_profit_price,
      risk: entry.price - entry.stop_loss_price,
    },
  });
  assert.equal(result.events[0].trigger, "stop_loss");
});

test("state advances once and persists only new model events", () => {
  const base = risingBars(180, baseStep), higher = risingBars(100, higherStep);
  const first = advanceState(emptyState(), base, higher);
  const repeated = advanceState(first, base, higher);
  assert.ok(first.events.length > 0);
  assert.deepEqual(repeated.events, first.events);
  assert.equal(repeated.last_processed_ms, base.at(-1).openTime);
  assert.equal(first.version, 3);
});

test("monitor quotes need a fresh timestamp and open market", () => {
  const now = Date.now();
  const quote = { mid: 100, timestamp: new Date(now).toISOString(), quoteAgeSeconds: 1, marketState: "open" };
  assert.equal(quoteIsFresh(quote, now), true);
  assert.equal(quoteIsFresh({ ...quote, marketState: "closed" }, now), false);
  assert.equal(quoteIsFresh({ ...quote, quoteAgeSeconds: 120 }, now), false);
});
