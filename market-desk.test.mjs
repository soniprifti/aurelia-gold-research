import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzeMarket, assetSubcategory, automaticPaperPlan, buildPlan, canAutoPaperEnter,
  autoPaperSignalSide, candleHistoryCoverage, combineTimeframeSignals, filterAssets, higherTimeframeFor, liveCandleBars, pickerAssets,
  classifyTradeOutcome, liveQuoteSource, managePaperTrade, mergeMarketAssets, mergePaperJournals, paperExit, paperStopExitReason, quoteAgeSeconds, quoteIsFresh, quoteMidpoint,
  computeMarketStructureOverlays, dailyPaperLossGuard, paperCooldownUntil, paperRiskBudget, paperUnrealizedR,
  reconcileBackgroundPaperTrades, resolvePrimarySignalState, summarizeJournal, unifiedAutoPaperSide, visibleSignalSide,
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

function marketStructureBars() {
  const values = [
    [10, 12, 8, 11], [11, 15, 10, 14], [14, 14, 9, 10], [10, 13, 7, 8],
    [8, 11, 8, 10], [10, 16, 9, 15], [15, 15, 10, 11], [11, 13, 5, 6],
    [6, 18, 6, 17], [17, 17, 8, 10], [10, 12, 6, 8], [8, 14, 7, 13],
    [13, 15, 9, 14], [14, 14, 5, 6], [6, 13, 4, 11], [11, 16, 10, 15],
  ];
  return values.map(([open, high, low, close], index) => ({
    time: Date.UTC(2026, 0, 1) + index * 60_000, open, high, low, close,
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
  const exchangeSource = { provider: "Binance.US", kind: "binance", symbol: "NEIROUSDT" };
  const rows = mergeMarketAssets([biquote], [
    { type: "Crypto", name: "NEIROUSD", description: "Kraken NEIRO" },
    { type: "Crypto", name: "NEIROUSDT", description: "Binance.US NEIRO", marketDataSource: "Binance.US", quoteSource: exchangeSource, historySource: { ...exchangeSource } },
    { type: "Other", name: "NEIRO" },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].description, biquote.description);
  assert.equal(rows[0].marketDataSource, "BiQuote");
  assert.equal(rows[0].quoteSource, null);
  assert.equal(rows[0].historySource, null);
  assert.equal(rows[1].marketDataSource, "Binance.US");
  assert.deepEqual(rows[1].quoteSource, rows[1].historySource);
  assert.deepEqual(pickerAssets(rows, "Crypto", "All", "neiro").map(row => row.name), ["NEIROUSD", "NEIROUSDT"]);
});

test("an open paper position stays on its entry quote source", () => {
  const exchangeSource = { provider: "Binance.US", kind: "binance", symbol: "BTCUSD" };
  const biquoteAsset = { marketDataSource: "BiQuote", quoteSource: null };
  const exchangeAsset = { marketDataSource: "Binance.US", quoteSource: exchangeSource };
  assert.deepEqual(liveQuoteSource(biquoteAsset), null);
  assert.deepEqual(liveQuoteSource(exchangeAsset), exchangeSource);
  assert.deepEqual(liveQuoteSource(biquoteAsset, { quoteSource: exchangeSource }), exchangeSource);
  assert.deepEqual(liveQuoteSource(exchangeAsset, { quoteSource: null }), null);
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

test("a stale 1m feed does not block the consensus unless 1m is selected", () => {
  const row = (interval, watchSide = "long", status = "ready") => ({ interval, status, watchSide, signalSide: watchSide, biasSide: watchSide, qualityPassed: true });
  const opts = { mode: "trend", selectedInterval: "5m", analysis: { watchSide: "long" }, quoteFresh: true };
  const no1m = row("1m", "none", "error");
  const ok = combineTimeframeSignals([no1m, row("5m"), row("15m"), row("1h"), row("4h")], opts);
  assert.equal(ok.side, "long");
  assert.equal(ok.total, 4);
  assert.equal(combineTimeframeSignals([no1m, row("5m"), row("15m", "short"), row("1h"), row("4h")], opts).side, "long");
  assert.equal(combineTimeframeSignals([no1m, row("5m"), row("15m"), row("1h"), row("4h", "short")], opts).side, "none");
  assert.equal(combineTimeframeSignals([row("1m", "short"), row("5m"), row("15m", "short"), row("1h"), row("4h")], opts).side, "none");
  assert.equal(combineTimeframeSignals([no1m, row("5m"), row("15m"), row("1h"), row("4h")], { ...opts, selectedInterval: "1m" }).side, "none");
  assert.equal(combineTimeframeSignals([row("1m"), row("5m"), row("15m"), row("1h")], opts).side, "none");
});

test("selected-timeframe watches stay visible while the stricter automatic paper gate waits", () => {
  const analysis = { signalMode: "trend", watchSide: "long", signalSide: "none" };
  const rows = ["1m", "5m", "15m", "1h", "4h"].map(interval => ({
    interval, status: "ready", watchSide: ["1m", "5m"].includes(interval) ? "long" : "none",
    signalSide: "none", biasSide: "none", qualityPassed: false,
  }));
  const gate = combineTimeframeSignals(rows, { mode: "trend", selectedInterval: "5m", analysis, quoteFresh: true });
  assert.equal(gate.side, "none");
  assert.equal(gate.reason, "1h must confirm the selected direction.");
  assert.equal(visibleSignalSide(analysis, "trend", true), "long");
  assert.equal(visibleSignalSide(analysis, "trend", false), "none");
  assert.equal(visibleSignalSide(analysis, "strict", true), "none");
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

test("market structure overlays compute swings, clustered levels, order blocks, and Fibonacci levels", () => {
  const bars = marketStructureBars();
  const kinds = ["trend", "level", "order-block", "fibonacci"];
  const overlays = computeMarketStructureOverlays(bars, kinds, 1);
  assert.ok(overlays.some(row => row.kind === "trend" && row.type === "swing-high"));
  assert.ok(overlays.some(row => row.kind === "trend" && row.type === "swing-low"));
  assert.ok(overlays.some(row => row.kind === "trend" && row.shape === "line"));
  assert.ok(overlays.some(row => row.kind === "level" && row.type === "support"));
  assert.ok(overlays.some(row => row.kind === "level" && row.type === "resistance"));
  assert.ok(overlays.some(row => row.kind === "order-block" && row.type === "bullish"));
  assert.ok(overlays.some(row => row.kind === "order-block" && row.type === "bearish"));
  assert.equal(overlays.filter(row => row.kind === "fibonacci").length, 7);
  assert.deepEqual(computeMarketStructureOverlays(bars, kinds, 1).map(row => row.id), overlays.map(row => row.id));
  assert.equal(computeMarketStructureOverlays(bars.slice(0, 2), kinds, 1).length, 0);
  assert.ok(computeMarketStructureOverlays([...bars, { ...bars.at(-1), time: bars.at(-1).time + 60_000, isOpen: true }], kinds, 1)
    .every(row => !row.id.includes(String((bars.at(-1).time + 60_000) / 1000))));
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
  const breakeven = managePaperTrade({
    side: "LONG", entry: 100, stop: 100.1, target: 110, risk: 5, stopStage: "BREAK EVEN",
  }, { bid: 100.1, mid: 100.1, quoteAgeSeconds: 1, marketState: "open" });
  assert.equal(breakeven.exit.reason, "BREAKEVEN STOP");
  assert.ok(Math.abs(breakeven.exit.pnlR) < 1e-9);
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
  assert.equal(stopped.exit.reason, "TRAILING STOP");
  assert.ok(Math.abs(stopped.exit.pnlPct - 4.1) < 1e-9);
  assert.ok(Math.abs(stopped.exit.pnlR - 0.82) < 1e-9);
  assert.equal(paperStopExitReason(0.02, "TRAILING"), "TRAILING STOP");
  assert.equal(paperStopExitReason(-0.02, "TRAILING"), "BREAKEVEN STOP");
  assert.equal(paperStopExitReason(-0.051, "INITIAL"), "STOP LOSS");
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

test("journal summary counts wins, breakeven, and losses by R and excludes breakeven from win rate", () => {
  const summary = summarizeJournal([
    { status: "CLOSED", pnlPct: -2, pnlR: -0.05, automatic: false },
    { status: "CLOSED", pnlPct: 4, pnlR: 2, automatic: true, closedAt: "2026-01-01T00:00:00Z" },
    { status: "CLOSED", pnlPct: -2, pnlR: -1, automatic: true, closedAt: "2026-01-02T00:00:00Z" },
    { status: "CLOSED", pnlPct: 1, pnlR: 0.5, automatic: true, exitReason: "MANUAL CLOSE", closedAt: "2026-01-03T00:00:00Z" },
    { status: "CLOSED", pnlPct: 0.02, pnlR: 0.05, automatic: true, closedAt: "2026-01-04T00:00:00Z" },
    { status: "CLOSED", pnlPct: -0.2, pnlR: -0.04, automatic: false },
    { status: "OPEN", pnlPct: null },
  ]);
  assert.deepEqual({
    closed: summary.closed, wins: summary.wins, breakeven: summary.breakeven,
    losses: summary.losses, winRate: summary.winRate, open: summary.open,
    robot: {
      total: summary.robot.total, open: summary.robot.open, closed: summary.robot.closed,
      manualClosed: summary.robot.manualClosed, controlClosed: summary.robot.controlClosed,
      wins: summary.robot.wins, breakeven: summary.robot.breakeven, losses: summary.robot.losses,
      winRate: summary.robot.winRate, profitFactor: summary.robot.profitFactor,
      maxDrawdownR: summary.robot.maxDrawdownR, equityCurve: summary.robot.equityCurve,
    },
  }, {
    closed: 6, wins: 2, breakeven: 3, losses: 1, winRate: 200 / 3, open: 1,
    robot: {
      total: 4, open: 0, closed: 3, manualClosed: 1, controlClosed: 0, wins: 1, breakeven: 1, losses: 1,
      winRate: 50, profitFactor: 2.05, maxDrawdownR: 1,
      equityCurve: [
        { closedAt: "2026-01-01T00:00:00Z", equityR: 2 },
        { closedAt: "2026-01-02T00:00:00Z", equityR: 1 },
        { closedAt: "2026-01-04T00:00:00Z", equityR: 1.05 },
      ],
    },
  });
  assert.ok(Math.abs(summary.netPct - 0.82) < 1e-9);
  assert.ok(Math.abs(summary.robot.averageR - 0.35) < 1e-9);
  assert.equal(quoteIsFresh({ bid: 1.1, quoteAgeSeconds: 1, marketState: "open" }), true);
});

test("trade outcome thresholds treat exactly plus or minus 0.05R as breakeven", () => {
  assert.equal(classifyTradeOutcome(0.051), "win");
  assert.equal(classifyTradeOutcome(0.05), "breakeven");
  assert.equal(classifyTradeOutcome(0), "breakeven");
  assert.equal(classifyTradeOutcome(-0.05), "breakeven");
  assert.equal(classifyTradeOutcome(-0.051), "loss");
  assert.equal(classifyTradeOutcome(null), null);
});

test("live quote age uses transport time or source timestamp and blocks stale quotes after 90 seconds", () => {
  const receivedQuote = { bid: 1.1, ask: 1.2, mid: 1.15, quoteAgeSeconds: 2, localReceivedAt: 1_000, marketState: "open" };
  assert.equal(quoteAgeSeconds(receivedQuote, 89_000), 90);
  assert.equal(quoteIsFresh(receivedQuote, 89_000), true);
  assert.equal(quoteAgeSeconds(receivedQuote, 90_001), 91.001);
  assert.equal(quoteIsFresh(receivedQuote, 90_001), false);
  assert.equal(quoteAgeSeconds({ timestamp: new Date(1_000).toISOString() }, 92_000), 91);
  assert.equal(quoteAgeSeconds({ bid: 1.1, quoteAgeSeconds: null }), null);
  assert.equal(quoteIsFresh({ bid: 1.1, quoteAgeSeconds: null }), false);
});

test("chart and header midpoint share the same quote price", () => {
  assert.equal(quoteMidpoint({ bid: 99, ask: 101, mid: 100.25 }), 100.25);
  assert.equal(quoteMidpoint({ bid: 99, ask: 101 }), 100);
  assert.equal(quoteMidpoint({ bid: 99 }), 99);
  assert.equal(quoteMidpoint({}), null);
});

test("server journal merges preserve newer rows and resolve equal-time updates", () => {
  const local = { id: "trade-1", status: "OPEN", updatedAt: "2026-05-01T00:00:00.000Z" };
  const remote = { ...local, status: "CLOSED", updatedAt: local.updatedAt };
  const newer = { ...local, status: "OPEN", updatedAt: "2026-04-30T23:59:00.000Z" };
  assert.deepEqual(mergePaperJournals([local], [newer, remote]), [remote]);
  assert.deepEqual(mergePaperJournals([remote], [newer]), [remote]);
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

test("background replay preserves the specific stop label in the journal", () => {
  const trade = {
    id: "worker:BTCUSD:5m:100:long", symbol: "BTCUSD", interval: "5m", side: "LONG", automatic: true,
    entry: 100, stop: 104.25, initialStop: 95, target: 110, initialRisk: 5, stopStage: "TRAILING",
    openedAt: new Date(200).toISOString(), status: "OPEN", exit: null,
  };
  const result = reconcileBackgroundPaperTrades([trade], [{
    type: "STOP_LOSS", sourceId: trade.id, symbol: "BTCUSD", interval: "5m", side: "long",
    signalAt: 100, openedAt: 200, time: 300, entry: 100, stop: 95, target: 110,
    exit: 104.25, pnlR: 0.83, pnlPct: 4.15, stopStage: "TRAILING", exitReason: "TRAILING STOP",
  }]);
  assert.equal(result.trades[0].exitReason, "TRAILING STOP");
});

test("timeframe consensus treats 1m as optional unless 1m is selected", () => {
  const opts = { mode: "trend", selectedInterval: "5m", analysis: { watchSide: "long" }, quoteFresh: true };
  const rowsWith = (sides, overrides = {}) => ["1m", "5m", "15m", "1h", "4h"].map((interval, i) => ({
    interval, status: "ready", watchSide: sides[i], ...overrides[interval],
  }));
  const allLong = ["long", "long", "long", "long", "long"];
  const oneMinuteError = { "1m": { status: "error", watchSide: undefined } };

  const full = combineTimeframeSignals(rowsWith(allLong), opts);
  assert.deepEqual([full.side, full.aligned, full.total], ["long", 5, 5]);

  const without1m = combineTimeframeSignals(rowsWith(allLong, oneMinuteError), opts);
  assert.deepEqual([without1m.side, without1m.aligned, without1m.total], ["long", 4, 4]);

  const threeOfFour = combineTimeframeSignals(rowsWith(["long", "long", "none", "long", "long"], oneMinuteError), opts);
  assert.deepEqual([threeOfFour.side, threeOfFour.aligned, threeOfFour.total], ["long", 3, 4]);

  const fourHourAgainst = combineTimeframeSignals(rowsWith(["long", "long", "long", "long", "short"]), opts);
  assert.equal(fourHourAgainst.side, "none");
  assert.equal(fourHourAgainst.reason, "4h must confirm the selected direction.");
  assert.deepEqual([fourHourAgainst.aligned, fourHourAgainst.total], [4, 5]);

  const threeOfFive = combineTimeframeSignals(rowsWith(["none", "long", "none", "long", "long"]), opts);
  assert.equal(threeOfFive.side, "none");
  assert.equal(threeOfFive.reason, "3/5 intervals align; at least 4/5 are required.");

  const selected1m = combineTimeframeSignals(rowsWith(allLong, oneMinuteError), { ...opts, selectedInterval: "1m" });
  assert.equal(selected1m.side, "none");
  assert.equal(selected1m.reason, "1m, 5m, 15m, 1h, 4h need usable closed-candle data.");

  const missing4h = combineTimeframeSignals(rowsWith(allLong).filter(row => row.interval !== "4h"), opts);
  assert.equal(missing4h.side, "none");
  assert.equal(missing4h.reason, "5m, 15m, 1h, 4h need usable closed-candle data.");
});
