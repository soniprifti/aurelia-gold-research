import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzeMarket, assetSubcategory, buildPlan, filterAssets, paperExit,
  quoteIsFresh, summarizeJournal,
} from "./market-desk.mjs";

function risingBars(count, higher = false) {
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + i + 0.01 * i * i;
    return {
      openTime: new Date(Date.UTC(2026, 0, 1) + i * (higher ? 3_600_000 : 900_000)).toISOString(),
      open: close - 0.2, high: close + 1, low: close - 1, close,
      isOpen: false,
    };
  }).reverse();
}

test("active symbols are grouped into usable crypto and forex subcategories", () => {
  assert.equal(assetSubcategory({ type: "Forex", name: "EURUSD" }), "Majors");
  assert.equal(assetSubcategory({ type: "Forex", name: "EURGBP" }), "Crosses");
  assert.equal(assetSubcategory({ type: "Forex", name: "USDTRY" }), "Exotics");
  assert.equal(assetSubcategory({ type: "Crypto", name: "BTCUSD" }), "Large-cap");
  const found = filterAssets([
    { type: "Crypto", name: "BTCUSD", description: "Bitcoin" },
    { type: "Crypto", name: "SUIUSD", description: "Sui" },
    { type: "Forex", name: "EURUSD", description: "Euro / Dollar" },
  ], "Crypto", "Large-cap", "btc");
  assert.deepEqual(found.map(row => row.name), ["BTCUSD"]);
});

test("analysis distinguishes a fresh entry trigger from a bullish scenario", () => {
  const quote = { bid: 361, ask: 362, mid: 361.5, quoteAgeSeconds: 2, marketState: "open", stale: false };
  const open = { ...risingBars(1)[0], isOpen: true };
  const base = [...risingBars(120), open], higher = risingBars(60, true);
  const result = analyzeMarket(base, higher, quote, { interval: "15m" });
  assert.equal(result.signalSide, "none");
  assert.equal(result.bars.length, 120);
  assert.equal(result.readout.bias, "bullish");
  const scenario = analyzeMarket(base, higher, quote, { interval: "15m", direction: "long" });
  assert.equal(scenario.signalSide, "none");
  assert.equal(scenario.plan.side, "long");
  assert.equal(scenario.plan.entry, 362);
  assert.ok(scenario.plan.stop < scenario.plan.entry);
  assert.ok(scenario.plan.target > scenario.plan.entry);
});

test("selected indicators are validated before they can trigger an entry", () => {
  const quote = { bid: 361, ask: 362, mid: 361.5, quoteAgeSeconds: 2, marketState: "open", stale: false };
  const base = risingBars(120), higher = risingBars(60, true);
  const result = analyzeMarket(base, higher, quote, {
    interval: "15m", direction: "long", indicators: { useMacd: true, useRsi: true, useHigherTimeframe: true, useBollinger: false },
  });
  assert.equal(result.readout.confluence.selected, 3);
  assert.equal(result.readout.indicators.rsi.includes("RSI"), true);
  assert.equal(result.plan.side, "long");
});

test("long and short plans use ATR stops and configurable reward/risk", () => {
  const quote = { bid: 99.9, ask: 100.1, mid: 100, quoteAgeSeconds: 1, marketState: "open" };
  const long = buildPlan("long", quote, 2, 1.5, 2);
  const short = buildPlan("short", quote, 2, 1.5, 2);
  assert.equal(long.entry, 100.1);
  assert.equal(long.stop, 97.1);
  assert.equal(long.target, 106.1);
  assert.equal(short.entry, 99.9);
  assert.equal(short.stop, 102.9);
  assert.equal(short.target, 93.9);
  assert.equal(buildPlan("long", { ...quote, quoteAgeSeconds: 180 }, 2), null);
});

test("paper positions close at side-aware stop or target prices", () => {
  const long = { side: "LONG", entry: 100, stop: 95, target: 110 };
  const stopped = paperExit(long, { bid: 94, mid: 94, quoteAgeSeconds: 1, marketState: "open" });
  assert.equal(stopped.reason, "STOP LOSS");
  assert.ok(stopped.pnlPct < 0);
  const short = { side: "SHORT", entry: 100, stop: 105, target: 90 };
  const won = paperExit(short, { ask: 89, mid: 88.9, quoteAgeSeconds: 1, marketState: "open" });
  assert.equal(won.reason, "TAKE PROFIT");
  assert.ok(won.pnlPct > 0);
  assert.equal(paperExit(long, { bid: 94, mid: 94, quoteAgeSeconds: 500, marketState: "open" }), null);
});

test("journal summary counts wins, losses, open trades, and combined return", () => {
  const summary = summarizeJournal([
    { status: "CLOSED", pnlPct: 4 },
    { status: "CLOSED", pnlPct: -2 },
    { status: "OPEN", pnlPct: null },
  ]);
  assert.deepEqual(summary, { closed: 2, wins: 1, losses: 1, winRate: 50, netPct: 2, open: 1 });
  assert.equal(quoteIsFresh({ bid: 1.1, quoteAgeSeconds: 1, marketState: "open" }), true);
});
