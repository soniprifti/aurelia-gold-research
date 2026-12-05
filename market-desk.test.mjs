import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzeMarket, assetSubcategory, automaticPaperPlan, buildPlan, canAutoPaperEnter,
  autoPaperSignalSide, candleHistoryCoverage, combineTimeframeSignals, filterAssets, higherTimeframeFor, liveCandleBars, pickerAssets,
  managePaperTrade, mergeMarketAssets, paperExit, quoteIsFresh,
  chartPointFromCoordinates, dailyPaperLossGuard, paperCooldownUntil, paperRiskBudget, paperUnrealizedR,
  reconcileBackgroundPaperTrades, resolvePrimarySignalState, summarizeJournal, unifiedAutoPaperSide,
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
    { type: "Crypto", name: "NEIROUSD", description: "NEIRO / Dollar", marketDataSource: "Kraken" },
    { type: "Forex", name: "EURUSD", description: "Euro / Dollar" },
  ], "Crypto", "Large-cap", "btc");
  assert.deepEqual(found.map(row => row.name), ["BTCUSD"]);
  assert.deepEqual(filterAssets([
    { type: "Crypto", name: "NEIROUSD", description: "NEIRO / Dollar", marketDataSource: "Kraken" },
    { type: "Crypto", name: "BTCUSD", description: "Bitcoin", marketDataSource: "BiQuote" },
  ], "Crypto", "All", "kraken").map(row => row.name), ["NEIROUSD"]);
  assert.deepEqual(filterAssets([
    { type: "Crypto", name: "NEIROUSD", description: "NEIRO / Dollar", marketDataSource: "Kraken" },
    { type: "Crypto", name: "BTCUSD", description: "Bitcoin", marketDataSource: "BiQuote" },
  ], "Crypto", "All", "biquote").map(row => row.name), ["BTCUSD"]);
});

test("crypto picker shows three featured coins until a search opens the full active list", () => {
  const rows = [
    { type: "Crypto", name: "ADAUSD", description: "Cardano" },
    { type: "Crypto", name: "BTCUSD", description: "Bitcoin" },
    { type: "Crypto", name: "ETHUSD", description: "Ethereum" },
    { type: "Crypto", name: "SOLUSD", description: "Solana" },
    { type: "Crypto", name: "SUIUSD", description: "Sui" },
    { type: "Forex", name: "EURUSD", description: "Euro / Dollar" },
  ];
  assert.deepEqual(pickerAssets(rows, "Crypto", "All", "", "BTCUSD").map(row => row.name), ["BTCUSD", "ETHUSD", "SOLUSD"]);
  assert.deepEqual(pickerAssets(rows, "Crypto", "All", "sui", "BTCUSD").map(row => row.name), ["SUIUSD"]);
  assert.deepEqual(pickerAssets(rows, "Crypto", "All", "", "ADAUSD").map(row => row.name), ["BTCUSD", "ETHUSD", "SOLUSD", "ADAUSD"]);
});

test("combined market lists keep BiQuote's overlapping instrument and expose exchange variants", () => {
  const biquote = { type: "Crypto", name: "NEIROUSD", description: "BiQuote NEIRO" };
  const rows = mergeMarketAssets([biquote], [
    { type: "Crypto", name: "NEIROUSD", description: "Kraken NEIRO" },
    { type: "Crypto", name: "NEIROUSDT", description: "Binance.US NEIRO" },
    { type: "Other", name: "NEIRO" },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0], biquote);
  assert.deepEqual(pickerAssets(rows, "Crypto", "All", "neiro").map(row => row.name), ["NEIROUSD", "NEIROUSDT"]);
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

test("automatic entry side must match four-of-five timeframe consensus including higher confirmations", () => {
  const intervals = ["1m", "5m", "15m", "1h", "4h"];
  const rows = intervals.map(interval => ({
    interval, status: "ready", watchSide: interval === "15m" ? "none" : "long",
    signalSide: interval === "15m" ? "none" : "long", biasSide: "long", qualityPassed: true,
  }));
  const trend = combineTimeframeSignals(rows, {
    mode: "trend", selectedInterval: "5m", analysis: { watchSide: "long" }, quoteFresh: true,
  });
  assert.equal(trend.side, "long");
  assert.equal(trend.aligned, 4);
  assert.equal(unifiedAutoPaperSide("long", trend.side), "long");
  assert.equal(unifiedAutoPaperSide("short", trend.side), "none");
  assert.equal(combineTimeframeSignals(rows.map(row => row.interval === "1h" ? { ...row, watchSide: "none" } : row), {
    mode: "trend", selectedInterval: "5m", analysis: { watchSide: "long" }, quoteFresh: true,
  }).side, "none");
  const strict = combineTimeframeSignals(rows, {
    mode: "strict", selectedInterval: "5m", analysis: { signalSide: "long" }, quoteFresh: true,
  });
  assert.equal(strict.side, "long");
  assert.equal(combineTimeframeSignals(rows.map(row => row.interval === "4h" ? { ...row, qualityPassed: false } : row), {
    mode: "strict", selectedInterval: "5m", analysis: { signalSide: "long" }, quoteFresh: true,
  }).side, "none");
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

test("paper plans require at least a 2R reward target", () => {
  const quote = { bid: 99.9, ask: 100.1, mid: 100, quoteAgeSeconds: 1, marketState: "open" };
  const long = buildPlan("long", quote, 2, 1.5, 2);
  const short = buildPlan("short", quote, 2, 1.5, 2);
  assert.equal(long.entry, 100.1);
  assert.equal(long.stop, 97.1);
  assert.equal(long.target, 106.1);
  assert.equal(short.entry, 99.9);
  assert.equal(short.stop, 102.9);
  assert.equal(short.target, 93.9);
  assert.equal(buildPlan("long", quote, 2, 1.5, 1.5), null);
  assert.equal(buildPlan("long", { ...quote, quoteAgeSeconds: 180 }, 2), null);
});

test("1m and 5m charts use the next supported higher timeframe", () => {
  assert.equal(higherTimeframeFor("1m"), "5m");
  assert.equal(higherTimeframeFor("5m"), "15m");
  assert.equal(higherTimeframeFor("15m"), "1h");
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

test("chart history coverage includes every valid feed candle and reports its date bounds", () => {
  const rows = risingBars(500);
  const coverage = candleHistoryCoverage(rows);
  assert.equal(coverage.count, 500);
  assert.equal(coverage.startAt, Date.parse(rows.at(-1).openTime));
  assert.equal(coverage.endAt, Date.parse(rows[0].openTime));
  assert.equal(candleHistoryCoverage([]), null);
});

test("manual drawing points resolve chart coordinates to valid candle time and price", () => {
  const calls = [];
  const point = chartPointFromCoordinates(48, 32, {
    coordinateToTime(x) { calls.push(["time", x]); return 1_700_000_000; },
  }, {
    coordinateToPrice(y) { calls.push(["price", y]); return 42_500; },
  });
  assert.deepEqual(point, { time: 1_700_000_000, price: 42_500 });
  assert.deepEqual(calls, [["time", 48], ["price", 32]]);
  assert.equal(chartPointFromCoordinates(48, 32, { coordinateToTime: () => null }, { coordinateToPrice: () => 1 }), null);
  assert.equal(chartPointFromCoordinates(48, 32, { coordinateToTime: () => 1 }, { coordinateToPrice: () => null }), null);
});

test("automatic paper entries require no open position, a fresh signal, and no safety pause", () => {
  const quote = { bid: 99.9, ask: 100.1, mid: 100, quoteAgeSeconds: 1, marketState: "open" };
  const analysis = { signalSide: "long", atr: 2, plan: null };
  const plan = automaticPaperPlan(analysis, quote, { stopAtrMultiple: 1.5, rewardRisk: 2 });
  assert.ok(plan.stop < plan.entry && plan.target > plan.entry);
  assert.equal(automaticPaperPlan({ ...analysis, signalSide: "none", paperEntrySide: "short" }, quote, { stopAtrMultiple: 1.5, rewardRisk: 2 }).side, "short");
  assert.equal(automaticPaperPlan({ ...analysis, signalSide: "none", plan: { side: "long" } }, quote, { stopAtrMultiple: 1.5, rewardRisk: 2 }), null);
  assert.equal(automaticPaperPlan(analysis, quote, { stopAtrMultiple: 0, rewardRisk: 2 }), null);
  const entry = { enabled: true, direction: "auto", signalSide: "long", barTime: 200, quote, openPositions: 0 };
  assert.equal(canAutoPaperEnter(entry), true);
  assert.equal(canAutoPaperEnter({ ...entry, direction: "long" }), false);
  assert.equal(canAutoPaperEnter({ ...entry, signalSide: "none" }), false);
  assert.equal(canAutoPaperEnter({ ...entry, alreadyRecorded: true }), false);
  assert.equal(canAutoPaperEnter({ ...entry, openPositions: 1 }), false);
  assert.equal(canAutoPaperEnter({ ...entry, dailyLossPaused: true }), false);
  assert.equal(canAutoPaperEnter({ ...entry, cooldownUntil: 201 }), false);
  assert.equal(canAutoPaperEnter({ ...entry, quote: { ...quote, quoteAgeSeconds: 120 } }), false);
});

test("paper risk sizing and UTC daily loss pause use saved R outcomes", () => {
  const plan = { entry: 100, stop: 95 };
  assert.deepEqual(paperRiskBudget(plan, { accountSize: 10_000, riskPercent: 0.5 }, { symbol: "BTCUSD", type: "Crypto" }), {
    accountSize: 10_000, riskPercent: 0.5, riskAmount: 50, stopDistance: 5, sizeUnits: 10,
  });
  assert.equal(paperRiskBudget(plan, { accountSize: 10_000, riskPercent: 0.5 }, { symbol: "EURGBP", type: "Forex" }).sizeUnits, null);
  const now = Date.UTC(2026, 0, 5, 12);
  const trades = [
    { status: "CLOSED", pnlR: -4, riskPercentAtEntry: 0.5, closedAt: new Date(now - 1_000).toISOString() },
    { status: "CLOSED", pnlR: 1, riskPercentAtEntry: 0.5, closedAt: new Date(now - 500).toISOString() },
    { status: "CLOSED", pnlR: -20, riskPercentAtEntry: 0.5, closedAt: new Date(now - 86_400_000).toISOString() },
  ];
  assert.deepEqual(dailyPaperLossGuard(trades, 2, now), { netPct: -1.5, lossPct: 1.5, paused: false, limit: 2 });
  assert.equal(dailyPaperLossGuard(trades.slice(0, 1), 2, now).paused, true);
  assert.equal(paperCooldownUntil([{ symbol: "BTCUSD", status: "CLOSED", closedAt: new Date(now).toISOString() }], "BTCUSD", "5m"), now + 900_000);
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

test("live paper management stores break-even and trailing stops using initial risk", () => {
  let trade = {
    side: "LONG", entry: 100, stop: 95, target: 110,
    risk: 5, initialStop: 95, initialRisk: 5, atrAtEntry: 2.5,
    stopAtrMultiple: 2, bestPrice: 100, stopStage: "INITIAL",
  };
  const atOneR = managePaperTrade(trade, { bid: 105, mid: 105, quoteAgeSeconds: 1, marketState: "open" });
  Object.assign(trade, atOneR.updates);
  assert.equal(trade.stop, 100.1);
  assert.equal(trade.stopStage, "BREAK EVEN");

  const atOnePointSixR = managePaperTrade(trade, { bid: 108, mid: 108, quoteAgeSeconds: 1, marketState: "open" });
  Object.assign(trade, atOnePointSixR.updates);
  assert.equal(trade.stop, 104.25);
  assert.equal(trade.stopStage, "TRAILING");

  const pullback = managePaperTrade(trade, { bid: 107, mid: 107, quoteAgeSeconds: 1, marketState: "open" });
  assert.equal(pullback.updates.stop, 104.25);
  Object.assign(trade, pullback.updates);
  const stopped = managePaperTrade(trade, { bid: 104.2, mid: 104.2, quoteAgeSeconds: 1, marketState: "open" });
  assert.equal(stopped.exit.reason, "STOP LOSS");
  assert.ok(Math.abs(stopped.exit.pnlPct - 4.1) < 1e-9);
  assert.ok(Math.abs(stopped.exit.pnlR - 0.82) < 1e-9);
});

test("primary screen prefers open paper positions and calculates live P&L in R", () => {
  const quote = { bid: 107.5, ask: 107.6, mid: 107.55, quoteAgeSeconds: 1, marketState: "open" };
  const open = { id: "open", symbol: "BTCUSD", side: "LONG", entry: 100, stop: 95, target: 110, status: "OPEN", openedAt: "2026-01-03T00:00:00Z" };
  const closed = { id: "closed", symbol: "BTCUSD", side: "SHORT", entry: 100, stop: 105, exit: 110, pnlR: -2, status: "CLOSED", closedAt: "2026-01-02T00:00:00Z" };
  const analysis = { signalMode: "trend", watchSide: "short", signalSide: "short" };
  const state = resolvePrimarySignalState({ analysis, trades: [closed, open], quote, symbol: "BTCUSD" });
  assert.equal(state.type, "OPEN");
  assert.equal(state.trade.id, "open");
  assert.equal(state.pnlR, 1.48);
  assert.ok(Math.abs(paperUnrealizedR({ ...open, side: "SHORT" }, quote) + 1.54) < 1e-9);
  assert.equal(resolvePrimarySignalState({ analysis, trades: [open], quote: { ...quote, quoteAgeSeconds: 120 }, symbol: "BTCUSD" }).pnlR, null);
});

test("primary screen shows a current watch before the most recent closed result", () => {
  const closed = { id: "closed", symbol: "BTCUSD", status: "CLOSED", pnlR: 2, closedAt: "2026-01-02T00:00:00Z" };
  const analysis = { signalMode: "trend", watchSide: "long", signalSide: "none" };
  assert.deepEqual(resolvePrimarySignalState({ analysis, trades: [closed], symbol: "BTCUSD" }), { type: "WATCHING", side: "long" });
  const result = resolvePrimarySignalState({ analysis: { watchSide: "none" }, trades: [closed], symbol: "BTCUSD" });
  assert.equal(result.type, "CLOSED");
  assert.equal(result.pnlR, 2);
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
      robot: {
        total: 3, open: 0, closed: 2, manualClosed: 1, controlClosed: 0, wins: 1, losses: 1,
        winRate: 50, averageR: 0.5, profitFactor: 2, maxDrawdownR: 1,
        equityCurve: [
          { closedAt: "2026-01-01T00:00:00Z", equityR: 2 },
          { closedAt: "2026-01-02T00:00:00Z", equityR: 1 },
        ],
      },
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
  assert.equal(result.trades[0].pnlPct, 4.9);
  assert.equal(reconcileBackgroundPaperTrades(result.trades, events).changed, false);
});
