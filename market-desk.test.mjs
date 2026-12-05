import assert from "node:assert/strict";
import test from "node:test";
import {
  ANALYSIS_INTERVALS, analyzeMarket, analyzeTimeframes, assetSubcategory, automaticPaperPlan, buildPlan, canAutoPaperEnter,
  autoPaperSignalSide, filterAssets, higherTimeframeFor, liveCandleBars, marketRegime, pairGoldskySignals, paperExit, quoteIsFresh, summarizeGoldskySignals, t1GoldskySignals,
  freezeSignalPlan, reconcileBackgroundPaperTrades, signalPlanKey, summarizeJournal,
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

function t1CycleBars(step = 900_000) {
  const closes = [
    ...Array.from({ length: 48 }, (_, i) => 100 + i),
    ...Array.from({ length: 48 }, (_, i) => 148 - i),
    ...Array.from({ length: 48 }, (_, i) => 100 + i),
  ];
  return closes.map((close, i) => ({
    openTime: new Date(Date.UTC(2026, 0, 1) + i * step).toISOString(),
    open: close - 0.2, high: close + 1, low: close - 1, close, isOpen: false,
  }));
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
  assert.equal(result.signalMode, "strict");
  assert.equal(result.watchSide, "long");
  assert.equal(result.plan, null);
  assert.equal(result.bars.length, 120);
  assert.equal(result.readout.bias, "bullish");
  const scenario = analyzeMarket(base, higher, quote, { interval: "15m", direction: "long" });
  assert.equal(scenario.signalSide, "none");
  assert.equal(scenario.plan.side, "long");
  assert.equal(scenario.plan.entry, 362);
  assert.ok(scenario.plan.stop < scenario.plan.entry);
  assert.ok(scenario.plan.target > scenario.plan.entry);
});

test("trend watch shows aligned direction even when no fresh crossover fired", () => {
  const quote = { bid: 361, ask: 362, mid: 361.5, quoteAgeSeconds: 2, marketState: "open" };
  const result = analyzeMarket(risingBars(120), risingBars(60, true), quote, { interval: "15m", signalMode: "trend" });
  assert.equal(result.signalSide, "none");
  assert.equal(result.watchSide, "long");
  assert.equal(result.signalMode, "trend");
  assert.equal(result.plan.side, "long");
  assert.match(result.reason, /trend watch/);
});

test("automatic Trend mode enters only after the aligned breakout closes", () => {
  const analysis = {
    signalSide: "none", watchSide: "long",
    bars: [{ high: 10, low: 8, close: 9 }, { high: 12, low: 9, close: 11 }],
  };
  assert.equal(autoPaperSignalSide(analysis, "trend"), "long");
  assert.equal(autoPaperSignalSide({ ...analysis, bars: [...analysis.bars.slice(0, 1), { high: 10, low: 8, close: 9 }] }, "trend"), "none");
  assert.equal(autoPaperSignalSide({ ...analysis, signalSide: "short" }, "strict"), "short");
});

test("T1 Goldsky ALB markers follow confirmed TEMA/MACD rules on every chart interval", () => {
  const intervals = [["1m", 60_000], ["5m", 300_000], ["15m", 900_000], ["1h", 3_600_000], ["4h", 14_400_000]];
  const baseline = t1GoldskySignals(t1CycleBars(), "15m");
  const expectedSides = baseline.map(event => event.side);
  assert.deepEqual(expectedSides, ["BUY", "SELL", "BUY"]);
  assert.equal(baseline[0].color, "#0028ff");
  assert.equal(baseline[1].color, "#ff0000");
  for (const [interval, step] of intervals) {
    const rows = t1CycleBars(step), events = t1GoldskySignals(rows, interval);
    assert.deepEqual(events.map(event => event.side), expectedSides);
    const firstBar = rows.find(bar => Date.parse(bar.openTime) === events[0].timestamp_ms);
    assert.equal(events[0].at, new Date(Date.parse(firstBar.openTime) + step).toISOString());
    assert.deepEqual(t1GoldskySignals([...rows, { ...rows.at(-1), openTime: new Date(Date.parse(rows.at(-1).openTime) + step).toISOString(), close: 10_000, isOpen: true }], interval), events);
  }
});

test("all timeframe scans use their own candles and higher-timeframe confirmation", () => {
  const steps = { "1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000 };
  const candles = Object.fromEntries(Object.entries(steps).map(([interval, step]) => [interval, { bars: t1CycleBars(step) }]));
  const quote = { bid: 100, ask: 100.1, mid: 100.05, quoteAgeSeconds: 1, marketState: "open" };
  const results = analyzeTimeframes(candles, quote, { symbol: "BTCUSD", signalMode: "trend" });
  assert.deepEqual(results.map(row => row.interval), [...ANALYSIS_INTERVALS]);
  assert.deepEqual(results.map(row => row.higherInterval), ["5m", "15m", "1h", "4h", "1d"]);
  assert.ok(results.every(row => row.status === "ready"));
  assert.ok(results.every(row => ["BUY", "SELL", "WAIT"].includes(row.goldskyMarker)));
  assert.equal(results[0].analysis.lastClosedBar.time, Date.parse(candles["1m"].bars.at(-1).openTime));
  assert.equal(results[4].analysis.lastClosedBar.time, Date.parse(candles["4h"].bars.at(-1).openTime));
  const partial = analyzeTimeframes(candles, quote, { symbol: "BTCUSD", errors: { "1d": new Error("feed unavailable") } });
  assert.ok(partial.slice(0, 4).every(row => row.status === "ready"));
  assert.equal(partial[4].status, "unavailable");
});

test("rolling directional efficiency flags choppy closes without treating a clean trend as choppy", () => {
  const makeBars = closes => closes.map((close, index) => ({
    openTime: new Date(Date.UTC(2026, 0, 1) + index * 60_000).toISOString(),
    open: close, high: close + 0.2, low: close - 0.2, close, isOpen: false,
  }));
  const choppy = makeBars(Array.from({ length: 25 }, (_, index) => 100 + (index % 2 ? 0.2 : -0.2)));
  const trending = makeBars(Array.from({ length: 25 }, (_, index) => 100 + index));
  assert.equal(marketRegime(choppy).state, "choppy");
  assert.equal(marketRegime(trending).state, "trending");
  assert.equal(marketRegime(trending.slice(0, 10)).state, "unknown");
});

test("T1 Goldsky results list only BUY-to-SELL pairs and preserve open buys", () => {
  const events = [
    { side: "SELL", timestamp_ms: 0, price: 99 },
    { side: "BUY", timestamp_ms: 1, at: "2026-01-01T00:15:00Z", price: 100 },
    { side: "BUY", timestamp_ms: 2, price: 150 },
    { side: "SELL", timestamp_ms: 3, at: "2026-01-01T00:45:00Z", price: 110 },
    { side: "BUY", timestamp_ms: 4, price: 100 },
    { side: "SELL", timestamp_ms: 5, price: 90 },
    { side: "BUY", timestamp_ms: 6, price: 100 },
    { side: "SELL", timestamp_ms: 7, price: 100 },
    { side: "BUY", timestamp_ms: 8, price: 200 },
  ];
  const pairs = pairGoldskySignals(events);
  assert.deepEqual(pairs.map(pair => [pair.entry.timestamp_ms, pair.exit?.timestamp_ms ?? null, pair.result]), [
    [1, 3, "WIN"], [4, 5, "LOSS"], [6, 7, "FLAT"], [8, null, "OPEN"],
  ]);
  const summary = summarizeGoldskySignals(events);
  assert.deepEqual(summary, {
    closed: 3, wins: 1, losses: 1, flats: 1, open: 1,
    winRate: 100 / 3, returnSumPct: 0, averagePct: 0, profitFactor: 1,
  });
  assert.deepEqual(summarizeGoldskySignals([]), {
    closed: 0, wins: 0, losses: 0, flats: 0, open: 0,
    winRate: null, returnSumPct: 0, averagePct: null, profitFactor: null,
  });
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

test("every chart interval uses its own next supported higher timeframe", () => {
  assert.deepEqual(
    ["1m", "5m", "15m", "1h", "4h"].map(higherTimeframeFor),
    ["5m", "15m", "1h", "4h", "1d"],
  );
  assert.equal(higherTimeframeFor("1d"), null);
});

test("an active signal keeps its displayed plan and trigger fixed across quote refreshes", () => {
  const options = { interval: "4h", signalMode: "trend", direction: "auto" };
  const first = { watchSide: "short", signalSide: "none", lastClosedBar: { time: 100, high: 110, low: 90 } };
  const key = signalPlanKey("BTCUSD", options, first);
  const firstPlan = { side: "short", entry: 99, stop: 105, target: 87 };
  const snapshot = freezeSignalPlan(null, key, firstPlan, first.lastClosedBar);
  const refreshed = { ...first, lastClosedBar: { time: 200, high: 120, low: 95 } };
  const refreshedKey = signalPlanKey("BTCUSD", options, refreshed);
  const locked = freezeSignalPlan(snapshot, refreshedKey, { side: "short", entry: 97, stop: 103, target: 85 }, refreshed.lastClosedBar);

  assert.equal(refreshedKey, key);
  assert.equal(locked.plan, firstPlan);
  assert.equal(locked.triggerBar, first.lastClosedBar);
  assert.equal(freezeSignalPlan(locked, "", null, null), null);
});

test("fresh strict signals get a new fixed plan for each signal candle", () => {
  const options = { interval: "4h", signalMode: "strict", direction: "auto" };
  const first = { signalSide: "short", lastClosedBar: { time: 100 } };
  const next = { signalSide: "short", lastClosedBar: { time: 200 } };
  assert.notEqual(signalPlanKey("BTCUSD", options, first), signalPlanKey("BTCUSD", options, next));
  assert.equal(signalPlanKey("BTCUSD", options, { ...next, signalSide: "none" }), "");
});

test("live chart candle follows the quote without changing closed candle inputs", () => {
  const time = Date.UTC(2026, 0, 1), closed = [{
    openTime: new Date(time).toISOString(), open: 100, high: 103, low: 99, close: 102, isOpen: false,
  }];
  const forming = { openTime: new Date(time + 60_000).toISOString(), open: 102, high: 104, low: 101, close: 103, isOpen: true };
  const quote = { bid: 104, ask: 104.2, mid: 104.1, quoteAgeSeconds: 1, marketState: "open" };
  const chart = liveCandleBars(closed, [...closed, forming], quote, "1m", time + 70_000);
  assert.equal(chart.length, 2);
  assert.equal(chart.at(-1).isOpen, true);
  assert.equal(chart.at(-1).close, quote.mid);
  assert.equal(chart.at(-1).high, quote.mid);
  assert.equal(chart.at(-1).low, 101);
  assert.equal(closed[0].close, 102);
  assert.equal(liveCandleBars(closed, [...closed, forming], { ...quote, quoteAgeSeconds: 120 }, "1m", time + 70_000).length, 1);
  assert.equal(liveCandleBars(closed, [...closed, forming], quote, "1m", time + 124_000).length, 2);
  assert.equal(liveCandleBars(closed, [...closed, forming], quote, "1m", time + 180_000).length, 1);
});

test("automatic paper entries take every unique signal, even with other open positions", () => {
  const quote = { bid: 99.9, ask: 100.1, mid: 100, quoteAgeSeconds: 1, marketState: "open" };
  const analysis = { signalSide: "long", atr: 2, plan: null };
  const plan = automaticPaperPlan(analysis, quote, { stopAtrMultiple: 1.5, rewardRisk: 2 });
  assert.ok(plan.stop < plan.entry && plan.target > plan.entry);
  assert.equal(automaticPaperPlan({ ...analysis, signalSide: "none", paperEntrySide: "short" }, quote, { stopAtrMultiple: 1.5, rewardRisk: 2 }).side, "short");
  assert.equal(automaticPaperPlan({ ...analysis, signalSide: "none", plan: { side: "long" } }, quote, { stopAtrMultiple: 1.5, rewardRisk: 2 }), null);
  assert.equal(automaticPaperPlan(analysis, quote, { stopAtrMultiple: 0, rewardRisk: 2 }), null);
  const entry = { enabled: true, direction: "auto", signalSide: "long", barTime: 200, quote, openPositions: 2 };
  assert.equal(canAutoPaperEnter(entry), true);
  assert.equal(canAutoPaperEnter({ ...entry, direction: "long" }), false);
  assert.equal(canAutoPaperEnter({ ...entry, signalSide: "none" }), false);
  assert.equal(canAutoPaperEnter({ ...entry, alreadyRecorded: true }), false);
  assert.equal(canAutoPaperEnter({ ...entry, openPositions: 100 }), false);
  assert.equal(canAutoPaperEnter({ ...entry, quote: { ...quote, quoteAgeSeconds: 120 } }), false);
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
    { status: "CLOSED", pnlPct: -2, automatic: false },
    { status: "CLOSED", pnlPct: 4, pnlR: 2, automatic: true, closedAt: "2026-01-01T00:00:00Z" },
    { status: "CLOSED", pnlPct: -2, pnlR: -1, automatic: true, closedAt: "2026-01-02T00:00:00Z" },
    { status: "CLOSED", pnlPct: 1, pnlR: 0.5, automatic: true, exitReason: "MANUAL CLOSE", closedAt: "2026-01-03T00:00:00Z" },
    { status: "OPEN", pnlPct: null },
  ]);
  assert.deepEqual(summary, {
    closed: 4, wins: 2, losses: 2, winRate: 50, netPct: 1, open: 1,
    robot: { total: 3, open: 0, closed: 2, manualClosed: 1, wins: 1, losses: 1, winRate: 50, averageR: 0.5, profitFactor: 2, maxDrawdownR: 1 },
  });
  assert.equal(quoteIsFresh({ bid: 1.1, quoteAgeSeconds: 1, marketState: "open" }), true);
});

test("background replay reconciles exits into the saved journal without duplicating local entries", () => {
  const trade = {
    id: "local-1", symbol: "BTCUSD", interval: "5m", side: "LONG", automatic: true,
    signalId: "BTCUSD:5m:100:long:trend breakout", entry: 100, stop: 95, target: 110,
    openedAt: new Date(200).toISOString(), status: "OPEN", exit: null,
  };
  const events = [
    { type: "ENTRY", source: "worker", sourceId: "worker:BTCUSD:5m:100:long", symbol: "BTCUSD", interval: "5m", side: "long", signalAt: 100, openedAt: 200, time: 200, entry: 100, stop: 95, target: 110 },
    { type: "TAKE_PROFIT", source: "worker", sourceId: "worker:BTCUSD:5m:100:long", symbol: "BTCUSD", interval: "5m", side: "long", signalAt: 100, openedAt: 200, time: 300, entry: 100, stop: 95, target: 110, exit: 105 },
  ];
  const result = reconcileBackgroundPaperTrades([trade], events);
  assert.equal(result.changed, true);
  assert.equal(result.trades.length, 1);
  assert.equal(result.trades[0].status, "CLOSED");
  assert.equal(result.trades[0].exitReason, "TAKE PROFIT");
  assert.equal(result.trades[0].pnlPct, 5);
  assert.equal(reconcileBackgroundPaperTrades(result.trades, events).changed, false);
});
