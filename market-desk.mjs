import { DEFAULT_MODEL, inspectLatestSetup, learnStrategy, modelKey, recoveryDelay, replayPaperSignals, validModel } from "./adaptive-learner.mjs?v=shared-replay-exports";

const API = "https://biquote.io/api";
const G10 = new Set(["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD"]);
const CURRENCIES = new Set([...G10, "CNY", "HKD", "SGD", "NOK", "SEK", "DKK", "MXN", "ZAR", "TRY", "PLN", "HUF", "CZK", "THB", "INR", "ILS", "KRW", "TWD", "BRL", "RUB", "AED", "SAR"]);
const MAJORS = new Set(["EURUSD", "GBPUSD", "USDJPY", "USDCHF", "USDCAD", "AUDUSD", "NZDUSD"]);
const LARGE_CRYPTO = new Set(["BTCUSD", "ETHUSD", "BNBUSD", "XRPUSD", "SOLUSD", "LTCUSD", "DOGEUSD", "ADAUSD", "BCHUSD", "LINKUSD", "DOTUSD", "TRXUSD", "AVAXUSD", "XLMUSD"]);
const STORAGE_KEY = "aurelia.paperTrades.v1";
const SELF_HEAL_KEY = "aurelia.selfHealing.v1";
const INDICATOR_KEY = "aurelia.indicators.v1";
const AUTO_PAPER_KEY = "aurelia.autoPaper.v1";
const SIGNAL_MODE_KEY = "aurelia.signalMode.v1";
export const MAX_OPEN_AUTO_PAPER = 100;
const INTERVAL_MS = Object.freeze({ "1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000 });
const HIGHER_INTERVAL = Object.freeze({ "1m": "5m", "5m": "15m", "15m": "1h", "1h": "4h", "4h": "1d" });
export const ANALYSIS_INTERVALS = Object.freeze(["1m", "5m", "15m", "1h", "4h"]);
const CANDLE_INTERVALS = Object.freeze([...new Set([...ANALYSIS_INTERVALS, ...ANALYSIS_INTERVALS.map(interval => HIGHER_INTERVAL[interval])])]);

function readSelfHealingSetting() {
  try {
    const saved = localStorage.getItem(SELF_HEAL_KEY);
    if (saved === null || saved === "true") return true;
    if (saved === "false") return false;
    localStorage.setItem(SELF_HEAL_KEY, "true");
    return true;
  } catch { return true; }
}

function readAutoPaperSetting() {
  try { return localStorage.getItem(AUTO_PAPER_KEY) !== "false"; } catch { return true; }
}

function readSignalMode() {
  try { return localStorage.getItem(SIGNAL_MODE_KEY) === "strict" ? "strict" : "trend"; } catch { return "trend"; }
}

function restoreIndicators() {
  try {
    const saved = JSON.parse(localStorage.getItem(INDICATOR_KEY) || "null");
    if (!saved || typeof saved !== "object") return;
    for (const [key, id] of [["useMacd", "indicator-macd"], ["useRsi", "indicator-rsi"],
      ["useHigherTimeframe", "indicator-higher"], ["useBollinger", "indicator-bollinger"]]) {
      if (typeof saved[key] === "boolean") el(id).checked = saved[key];
    }
  } catch {
    try { localStorage.removeItem(INDICATOR_KEY); } catch {}
  }
}

export function assetSubcategory(row) {
  if (row.type === "Crypto") return LARGE_CRYPTO.has(row.name) ? "Large-cap" : "Altcoins";
  if (row.type !== "Forex") return "Other";
  const pair = /^([A-Z]{3})([A-Z]{3})$/.exec(row.name);
  if (!pair) return "Other";
  if (MAJORS.has(row.name)) return "Majors";
  if (G10.has(pair[1]) && G10.has(pair[2]) && pair[1] !== "USD" && pair[2] !== "USD") return "Crosses";
  if (CURRENCIES.has(pair[1]) && CURRENCIES.has(pair[2])) return "Exotics";
  return "Other";
}

export function filterAssets(rows, assetClass, category = "All", query = "") {
  const search = query.trim().toLowerCase();
  return rows.filter(row => row.type === assetClass)
    .filter(row => category === "All" || assetSubcategory(row) === category)
    .filter(row => !search || `${row.name} ${row.description || ""}`.toLowerCase().includes(search))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function ema(values, length) {
  const result = Array(values.length).fill(Number.NaN);
  if (!values.length) return result;
  const alpha = 2 / (length + 1);
  result[0] = values[0];
  for (let i = 1; i < values.length; i++) result[i] = alpha * values[i] + (1 - alpha) * result[i - 1];
  return result;
}

function tema(values, length) {
  const first = ema(values, length), second = ema(first, length), third = ema(second, length);
  return values.map((_, i) => 3 * (first[i] - second[i]) + third[i]);
}

function rollingMean(values, length) {
  const result = Array(values.length).fill(Number.NaN);
  for (let i = length - 1; i < values.length; i++) {
    const sample = values.slice(i - length + 1, i + 1);
    if (sample.every(Number.isFinite)) result[i] = sample.reduce((sum, value) => sum + value, 0) / length;
  }
  return result;
}

// Reimplements the user's MPL-2.0 T1 Goldsky ALB defaults on confirmed chart candles.
export function t1GoldskySignals(rows, interval = "15m") {
  const bars = closedBars(rows);
  if (bars.length < 10) return [];
  const closes = bars.map(bar => bar.close);
  const temaLine = tema(closes, 8);
  const macdFast = ema(closes, 8), macdSlow = ema(closes, 14);
  const macdLine = macdFast.map((value, index) => value - macdSlow[index]);
  const macdSignal = rollingMean(macdLine, 9);
  const events = [];
  let lastTran = false, buyPrice = 0;
  const barDuration = INTERVAL_MS[interval] || 0;
  for (let index = 1; index < bars.length; index++) {
    if (![temaLine[index - 1], temaLine[index], macdLine[index], macdSignal[index]].every(Number.isFinite)) continue;
    const rising = temaLine[index] >= temaLine[index - 1];
    const falling = !rising;
    const macdBullish = macdLine[index] >= macdSignal[index];
    if (rising && !lastTran && macdBullish) {
      const bar = bars[index];
      buyPrice = bar.close;
      lastTran = true;
      events.push({ side: "BUY", timestamp_ms: bar.time, at: new Date(bar.time + barDuration).toISOString(), price: bar.close, trigger: "tema_rising_macd_bullish", color: "#0028ff" });
    } else if (falling && lastTran && !macdBullish) {
      const bar = bars[index];
      const color = bar.close > buyPrice ? "#ff0000" : "#000000";
      lastTran = false;
      events.push({ side: "SELL", timestamp_ms: bar.time, at: new Date(bar.time + barDuration).toISOString(), price: bar.close, trigger: "tema_falling_macd_bearish", color });
    }
  }
  return events;
}

export function pairGoldskySignals(events) {
  const pairs = [];
  let entry = null;
  const ordered = (Array.isArray(events) ? events : [])
    .filter(event => event && ["BUY", "SELL"].includes(event.side))
    .sort((a, b) => Number(a.timestamp_ms) - Number(b.timestamp_ms));
  for (const event of ordered) {
    const price = Number(event.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    if (event.side === "BUY") {
      if (!entry) entry = event;
      continue;
    }
    if (!entry) continue;
    const resultPct = 100 * (price - Number(entry.price)) / Number(entry.price);
    pairs.push({ entry, exit: event, pnlPct: resultPct, result: resultPct > 0 ? "WIN" : resultPct < 0 ? "LOSS" : "FLAT" });
    entry = null;
  }
  if (entry) pairs.push({ entry, exit: null, pnlPct: null, result: "OPEN" });
  return pairs;
}

export function summarizeGoldskySignals(events) {
  const pairs = pairGoldskySignals(events);
  const closedPairs = pairs.filter(pair => pair.exit);
  const wins = closedPairs.filter(pair => pair.result === "WIN");
  const losses = closedPairs.filter(pair => pair.result === "LOSS");
  const flats = closedPairs.filter(pair => pair.result === "FLAT");
  const returnSumPct = closedPairs.reduce((sum, pair) => sum + pair.pnlPct, 0);
  const gainsPct = wins.reduce((sum, pair) => sum + pair.pnlPct, 0);
  const lossesPct = losses.reduce((sum, pair) => sum + Math.abs(pair.pnlPct), 0);
  const closed = closedPairs.length;
  return {
    closed, wins: wins.length, losses: losses.length, flats: flats.length,
    open: pairs.some(pair => !pair.exit) ? 1 : 0,
    winRate: closed ? 100 * wins.length / closed : null,
    returnSumPct,
    averagePct: closed ? returnSumPct / closed : null,
    profitFactor: lossesPct ? gainsPct / lossesPct : gainsPct ? Infinity : null,
  };
}

function closedBars(rows) {
  return (Array.isArray(rows) ? rows : []).filter(row => row && row.isOpen !== true)
    .map(row => ({
      ...row,
      open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close),
      time: Date.parse(row.openTime),
    }))
    .filter(row => [row.open, row.high, row.low, row.close, row.time].every(Number.isFinite)
      && row.open > 0 && row.high > 0 && row.low > 0 && row.close > 0 && row.low <= row.high)
    .sort((a, b) => a.time - b.time);
}

export function quoteIsFresh(quote) {
  const receivedAt = Number(quote?.localReceivedAt) || Date.now();
  const age = Number(quote?.quoteAgeSeconds) + Math.max(0, Date.now() - receivedAt) / 1000;
  return Boolean(quote && quote.marketState !== "closed" && quote.stale !== true
    && Number.isFinite(age) && age <= 90 && Number(quote.mid || quote.bid || quote.ask) > 0);
}

export function buildPlan(side, quote, atr, stopAtrMultiple = 1.5, rewardRisk = 2) {
  if (!["long", "short"].includes(side) || !quoteIsFresh(quote) || !Number.isFinite(atr) || atr <= 0) return null;
  const entry = Number(side === "long" ? quote.ask || quote.mid : quote.bid || quote.mid);
  const risk = atr * stopAtrMultiple;
  const stop = side === "long" ? entry - risk : entry + risk;
  const target = side === "long" ? entry + risk * rewardRisk : entry - risk * rewardRisk;
  if (![entry, stop, target].every(Number.isFinite) || entry <= 0 || stop <= 0 || target <= 0) return null;
  return { side, entry, stop, target, risk, rewardRisk, stopAtrMultiple };
}

export function higherTimeframeFor(interval) {
  return HIGHER_INTERVAL[interval] || null;
}

export function liveCandleBars(closedRows, rawRows, quote, interval, now = Date.now()) {
  const closed = closedBars(closedRows);
  const duration = INTERVAL_MS[interval], last = closed.at(-1);
  if (!duration || !last || !quoteIsFresh(quote)) return closed;
  const mid = Number(quote.mid || (Number(quote.bid) + Number(quote.ask)) / 2);
  if (!Number.isFinite(mid) || mid <= 0) return closed;
  const openRow = (Array.isArray(rawRows) ? rawRows : []).filter(row => row?.isOpen === true)
    .map(row => ({ ...row, time: Date.parse(row.openTime ?? row.time) }))
    .filter(row => Number.isFinite(row.time) && Number(row.open) > 0)
    .sort((a, b) => a.time - b.time).at(-1);
  if (!openRow) return closed;
  const time = openRow.time;
  if (time <= last.time || time > now + 5_000 || time + duration + 5_000 <= now) return closed;
  const open = Number(openRow.open);
  const high = Math.max(open, mid, Number(openRow.high) || open);
  const low = Math.min(open, mid, Number(openRow.low) || open);
  return [...closed, { time, open, high, low, close: mid, isOpen: true }];
}

export function automaticPaperPlan(analysis, quote, options = {}) {
  const side = analysis?.paperEntrySide || analysis?.signalSide;
  if (!analysis || !["long", "short"].includes(side)) return null;
  const stopAtrMultiple = Number(options.stopAtrMultiple), rewardRisk = Number(options.rewardRisk);
  if (!Number.isFinite(stopAtrMultiple) || stopAtrMultiple < 0.5
    || !Number.isFinite(rewardRisk) || rewardRisk < 1) return null;
  return buildPlan(side, quote, analysis.atr, stopAtrMultiple, rewardRisk);
}

export function autoPaperSignalSide(analysis, mode = "strict") {
  if (!analysis) return "none";
  if (mode !== "trend") return ["long", "short"].includes(analysis.signalSide) ? analysis.signalSide : "none";
  const side = analysis.watchSide, bars = analysis.bars || [];
  if (!["long", "short"].includes(side) || bars.length < 2) return "none";
  const current = bars.at(-1), previous = bars.at(-2);
  return side === "long" && current.close > previous.high || side === "short" && current.close < previous.low
    ? side : "none";
}

export function canAutoPaperEnter({ enabled, direction, signalSide, barTime, quote, alreadyRecorded = false, openPositions = 0 }) {
  return enabled === true && direction === "auto" && ["long", "short"].includes(signalSide)
    && Number.isFinite(Number(barTime)) && quoteIsFresh(quote)
    && alreadyRecorded !== true && openPositions < MAX_OPEN_AUTO_PAPER;
}

export function analyzeMarket(baseRows, higherRows, quote, options = {}) {
  const bars = closedBars(baseRows), higher = closedBars(higherRows);
  if (bars.length < 40 || higher.length < 20) return { bars, higher, signalSide: "none", watchSide: "none", plan: null, reason: "Not enough closed candles for a reliable calculation." };
  const higherInterval = higherTimeframeFor(options.interval || "15m");
  const learnedModel = validModel(options.model) ? options.model : null;
  const model = learnedModel || { ...DEFAULT_MODEL, ...(options.indicators || {}) };
  const readout = inspectLatestSetup(bars, higher, model, options.interval || "15m", higherInterval);
  if (!readout) return { bars, higher, signalSide: "none", watchSide: "none", plan: null, reason: "Waiting for enough indicator history." };
  const signalSide = readout.signalSide, watchSide = readout.watchSide, atr = readout.atr;
  const requested = options.direction || "auto";
  const signalMode = options.signalMode === "trend" ? "trend" : "strict";
  const activeSide = signalMode === "trend" ? watchSide : signalSide;
  const planSide = requested === "auto" ? activeSide : requested;
  const stopAtrMultiple = learnedModel ? model.stopAtrMultiple : (Number(options.stopAtrMultiple) || 1.5);
  const rewardRisk = learnedModel ? model.rewardRisk : (Number(options.rewardRisk) || 2);
  const plan = buildPlan(planSide, quote, atr, stopAtrMultiple, rewardRisk);
  const sideLabel = side => side === "long" ? "Bullish" : "Bearish";
  const confirmationStatus = readout.confluence.selected
    ? `${readout.confluence.aligned}/${readout.confluence.selected} selected confirmations align (minimum ${readout.confluence.minimum})`
    : "no extra confirmations selected; EMA bias only";
  const reason = !quoteIsFresh(quote) ? "The latest quote is stale or the market is closed."
    : requested !== "auto" && signalSide === "none" ? `Hypothetical ${requested} scenario only; no fresh EMA crossover is active.`
      : signalMode === "trend" && watchSide !== "none" ? `${sideLabel(watchSide)} trend watch. ${confirmationStatus}; wait for a closed-candle price confirmation.`
        : signalMode === "trend" ? `No aligned trend watch. ${confirmationStatus} with the ${readout.bias} bias.`
          : signalSide === "none" ? "No fresh EMA crossover trigger. Switch to Trend watch for the current directional bias."
            : `${sideLabel(signalSide)} EMA ${model.fast}/${model.slow} cross confirmed by the selected indicators.`;
  return { bars, higher, quote, atr, signalSide, watchSide, signalMode, plan, reason, model: options.model || null, readout, lastClosedBar: readout.lastClosedBar };
}

export function signalPlanKey(symbol, options, analysis) {
  const direction = options?.direction || "auto";
  const signalMode = options?.signalMode === "trend" ? "trend" : "strict";
  const side = direction === "auto"
    ? signalMode === "trend" ? analysis?.watchSide : analysis?.signalSide
    : direction;
  const barTime = Number(analysis?.lastClosedBar?.time);
  if (!["long", "short"].includes(side) || !Number.isFinite(barTime)) return "";
  const generation = direction === "auto" && signalMode === "trend" ? "watch" : barTime;
  return [symbol, options?.interval || "", signalMode, direction, side, generation].join(":");
}

export function freezeSignalPlan(previous, key, plan, triggerBar) {
  if (!key) return null;
  const sameSignal = previous?.key === key;
  if (sameSignal && previous.plan) return previous;
  return {
    key,
    plan: plan || (sameSignal ? previous.plan : null),
    triggerBar: sameSignal ? previous.triggerBar : triggerBar || null,
  };
}

export function marketRegime(rows, period = 20) {
  const lookback = Number.isInteger(period) && period >= 2 ? period : 20;
  const bars = closedBars(rows).slice(-(lookback + 1));
  if (bars.length < lookback + 1) return { state: "unknown", efficiency: null };
  const closes = bars.map(bar => bar.close);
  let path = 0;
  for (let i = 1; i < closes.length; i++) path += Math.abs(closes[i] - closes[i - 1]);
  const efficiency = path ? Math.abs(closes.at(-1) - closes[0]) / path : 0;
  return {
    state: efficiency < 0.22 ? "choppy" : efficiency >= 0.38 ? "trending" : "mixed",
    efficiency,
  };
}

export function analyzeTimeframes(candlesByInterval, quote, options = {}) {
  const errors = options.errors || {};
  return ANALYSIS_INTERVALS.map(interval => {
    const higherInterval = HIGHER_INTERVAL[interval];
    const base = candlesByInterval?.[interval];
    const higher = candlesByInterval?.[higherInterval];
    const error = errors[interval] || errors[higherInterval];
    if (!base || !higher || error) {
      return { interval, higherInterval, status: "unavailable", error: error?.message || "Candle history unavailable." };
    }
    const model = validModel(options.models?.[interval]) ? options.models[interval] : null;
    const analysis = analyzeMarket(base.bars || base, higher.bars || higher, quote, {
      interval, signalMode: options.signalMode, indicators: options.indicators, model,
    });
    const events = options.symbol === "BTCUSD" ? t1GoldskySignals(base.bars || base, interval) : [];
    return {
      interval,
      higherInterval,
      status: analysis.readout ? "ready" : "building",
      analysis,
      regime: marketRegime(base.bars || base),
      model: model || { ...DEFAULT_MODEL, ...(options.indicators || {}) },
      learned: Boolean(model),
      goldskyMarker: events.at(-1)?.side || (options.symbol === "BTCUSD" ? "WAIT" : null),
    };
  });
}

export function paperExit(trade, quote) {
  if (!quoteIsFresh(quote)) return null;
  const side = trade.side.toLowerCase();
  const exit = Number(side === "long" ? quote.bid || quote.mid : quote.ask || quote.mid);
  const stopHit = side === "long" ? exit <= trade.stop : exit >= trade.stop;
  const targetHit = side === "long" ? exit >= trade.target : exit <= trade.target;
  if (!stopHit && !targetHit) return null;
  const pnlPct = side === "long" ? 100 * (exit - trade.entry) / trade.entry : 100 * (trade.entry - exit) / trade.entry;
  const risk = Math.abs(Number(trade.entry) - Number(trade.stop));
  const pnlR = risk > 0 ? (side === "long" ? exit - trade.entry : trade.entry - exit) / risk : null;
  return { exit, pnlPct, pnlR, reason: stopHit ? "STOP LOSS" : "TAKE PROFIT", closedAt: quote.timestamp || new Date().toISOString() };
}

function tradeResultR(trade) {
  const saved = trade.pnlR === null || trade.pnlR === undefined ? Number.NaN : Number(trade.pnlR);
  if (Number.isFinite(saved)) return saved;
  const risk = Math.abs(Number(trade.entry) - Number(trade.stop)), exit = Number(trade.exit);
  if (!Number.isFinite(risk) || risk <= 0 || !Number.isFinite(exit)) return null;
  const direction = String(trade.side).toLowerCase() === "long" ? 1 : -1;
  return direction * (exit - Number(trade.entry)) / risk;
}

export function summarizeJournal(trades) {
  const closed = trades.filter(trade => trade.status !== "OPEN");
  const wins = closed.filter(trade => Number(trade.pnlPct) > 0).length;
  const losses = closed.filter(trade => Number(trade.pnlPct) < 0).length;
  const robotTrades = trades.filter(trade => trade.automatic === true);
  const robotManualClosed = robotTrades.filter(trade => trade.status !== "OPEN" && trade.exitReason === "MANUAL CLOSE").length;
  const robotClosed = robotTrades.filter(trade => trade.status !== "OPEN" && trade.exitReason !== "MANUAL CLOSE");
  const robotReturns = robotClosed.map(trade => ({ trade, r: tradeResultR(trade) }))
    .filter(row => Number.isFinite(row.r));
  let equityR = 0, peakR = 0, maxDrawdownR = 0, gainR = 0, lossR = 0;
  for (const row of robotReturns.sort((a, b) => Date.parse(a.trade.closedAt || "") - Date.parse(b.trade.closedAt || ""))) {
    equityR += row.r;
    peakR = Math.max(peakR, equityR);
    maxDrawdownR = Math.max(maxDrawdownR, peakR - equityR);
    if (row.r > 0) gainR += row.r;
    else if (row.r < 0) lossR += Math.abs(row.r);
  }
  const robotWins = robotReturns.filter(row => row.r > 0).length;
  const robotLosses = robotReturns.filter(row => row.r < 0).length;
  return {
    closed: closed.length, wins, losses,
    winRate: closed.length ? 100 * wins / closed.length : null,
    netPct: closed.reduce((sum, trade) => sum + (Number(trade.pnlPct) || 0), 0),
    open: trades.filter(trade => trade.status === "OPEN").length,
    robot: {
      total: robotTrades.length, open: robotTrades.filter(trade => trade.status === "OPEN").length,
      closed: robotClosed.length, manualClosed: robotManualClosed, wins: robotWins, losses: robotLosses,
      winRate: robotClosed.length ? 100 * robotWins / robotClosed.length : null,
      averageR: robotReturns.length ? equityR / robotReturns.length : null,
      profitFactor: lossR ? gainR / lossR : gainR ? Infinity : null,
      maxDrawdownR,
    },
  };
}

export function reconcileBackgroundPaperTrades(trades, events) {
  const rows = Array.isArray(trades) ? [...trades] : [];
  let changed = false;
  const locate = event => rows.find(trade => trade.id === event.sourceId) || rows.find(trade => {
    if (trade.automatic !== true || trade.symbol !== event.symbol || trade.interval !== event.interval
      || trade.side.toLowerCase() !== event.side) return false;
    return Number(String(trade.signalId || "").split(":")[2]) === Number(event.signalAt);
  });
  const makeTrade = event => ({
    id: event.sourceId || `background:${event.symbol}:${event.interval}:${event.signalAt}:${event.side}`,
    symbol: event.symbol, description: event.symbol, assetClass: "Crypto", side: event.side.toUpperCase(),
    entry: Number(event.entry), stop: Number(event.stop), target: Number(event.target), interval: event.interval,
    signalId: `${event.symbol}:${event.interval}:${event.signalAt}:${event.side}:background`,
    signalType: event.source === "browser" ? "existing paper position" : "background replay",
    automatic: event.source !== "browser", learningKey: "",
    openedAt: new Date(Number(event.openedAt)).toISOString(), status: "OPEN",
    exit: null, closedAt: null, pnlR: null, pnlPct: null, exitReason: null,
  });
  const ordered = [...(Array.isArray(events) ? events : [])].sort((a, b) => Number(a.time) - Number(b.time));
  for (const event of ordered) {
    if (!["ENTRY", "TAKE_PROFIT", "STOP_LOSS"].includes(event.type) || !event.sourceId) continue;
    let trade = locate(event);
    if (event.type === "ENTRY") {
      if (!trade && Number.isFinite(Number(event.entry)) && Number.isFinite(Number(event.stop)) && Number.isFinite(Number(event.target))) {
        trade = makeTrade(event);
        rows.push(trade);
        changed = true;
      }
      continue;
    }
    if (!trade && Number.isFinite(Number(event.entry)) && Number.isFinite(Number(event.stop)) && Number.isFinite(Number(event.target))) {
      trade = makeTrade(event);
      rows.push(trade);
      changed = true;
    }
    if (!trade || trade.status !== "OPEN") continue;
    const exit = Number(event.exit), entry = Number(trade.entry), risk = Math.abs(entry - Number(trade.stop));
    if (![exit, entry, risk].every(Number.isFinite) || risk <= 0) continue;
    const direction = trade.side === "LONG" ? 1 : -1;
    Object.assign(trade, {
      exit, closedAt: new Date(Number(event.time)).toISOString(), status: "CLOSED",
      pnlPct: 100 * direction * (exit - entry) / entry,
      pnlR: direction * (exit - entry) / risk,
      exitReason: event.type === "TAKE_PROFIT" ? "TAKE PROFIT" : "STOP LOSS",
    });
    changed = true;
  }
  return { trades: rows, changed };
}

const el = id => document.getElementById(id);
const svgEl = (name, attrs = {}, text = "") => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
};
const priceText = (value, symbol, type) => {
  if (!Number.isFinite(Number(value))) return "—";
  const jpy = type === "Forex" && symbol.includes("JPY");
  const digits = type === "Forex" ? (jpy ? 3 : 5) : Number(value) < 1 ? 6 : Number(value) < 1000 ? 4 : 2;
  return Number(value).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
};
const localTime = value => value ? new Date(value).toLocaleString() : "—";

const state = {
  assets: [], assetClass: "Crypto", category: "All", symbol: "BTCUSD",
  bars: [], higherBars: [], quote: null, quoteBySymbol: {}, analysis: null, journal: loadJournal(),
  signalPlan: null, signalPlans: new Map(),
  timeframeCandles: {}, timeframeErrors: {}, timeframeAnalyses: [], timeframeSymbol: "",
  requestId: 0, refreshingQuotes: false, lastAnalysisAt: 0, lastGoodAt: 0, selfHealing: readSelfHealingSetting(),
  autoPaper: { enabled: readAutoPaperSetting(), initialized: false, lastBarTime: 0, message: "" },
  historicalReplay: { signature: "", result: null },
  signalMode: readSignalMode(),
  recovery: { timer: null, dueAt: 0, attempts: 0, lastError: "", retryAction: null },
  learning: { marketKey: "", signature: "", model: null, result: null, busy: false },
};

function loadJournal() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(value) ? value.filter(row => row && row.id && row.symbol && row.status) : [];
  } catch { return []; }
}

function saveJournal() {
  state.journal = state.journal.slice(-5000);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.journal)); } catch {}
}

function selectedAsset() {
  return state.assets.find(row => row.name === state.symbol && row.type === state.assetClass);
}

function categoryChoices() {
  return state.assetClass === "Crypto" ? ["All", "Large-cap", "Altcoins"] : ["All", "Majors", "Crosses", "Exotics", "Other"];
}

function renderCategories() {
  const select = el("asset-category");
  select.replaceChildren();
  for (const category of categoryChoices()) {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category === "All" ? "All active" : category;
    select.append(option);
  }
  state.category = "All";
  select.value = state.category;
}

function renderSymbols(preferred = state.symbol) {
  const select = el("asset-symbol"), query = el("asset-search").value;
  const rows = filterAssets(state.assets, state.assetClass, state.category, query);
  select.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement("option");
    empty.value = ""; empty.textContent = "No active instruments in this group";
    select.append(empty);
    state.symbol = "";
  } else {
    for (const row of rows) {
      const option = document.createElement("option");
      option.value = row.name;
      option.textContent = `${row.name} · ${row.description || row.name}`;
      select.append(option);
    }
    state.symbol = rows.some(row => row.name === preferred) ? preferred
      : rows.find(row => row.name === (state.assetClass === "Crypto" ? "BTCUSD" : "EURUSD"))?.name || rows[0].name;
    select.value = state.symbol;
  }
  const available = state.assets.filter(row => row.type === state.assetClass).length;
  el("market-universe").textContent = `${rows.length} shown · ${available} active ${state.assetClass.toLowerCase()} instruments`;
  if (state.symbol) loadAnalysis();
  else {
    state.requestId++;
    clearAnalysis("No active instruments match this search and subcategory.");
    setFeedStatus("stale", "NO INSTRUMENT SELECTED");
  }
}

function readIndicators() {
  return {
    useMacd: el("indicator-macd").checked,
    useRsi: el("indicator-rsi").checked,
    useHigherTimeframe: el("indicator-higher").checked,
    useBollinger: el("indicator-bollinger").checked,
  };
}

function getOptions() {
  const stopAtr = Number(el("risk-atr").value), rewardRisk = Number(el("risk-reward").value);
  const model = validModel(state.learning.model) ? state.learning.model : null;
  return {
    direction: el("analysis-direction").value,
    signalMode: state.signalMode,
    stopAtrMultiple: model?.stopAtrMultiple ?? Math.min(5, Math.max(0.5, Number.isFinite(stopAtr) ? stopAtr : 1.5)),
    rewardRisk: model?.rewardRisk ?? Math.min(5, Math.max(1, Number.isFinite(rewardRisk) ? rewardRisk : 2)),
    interval: el("market-interval").value,
    indicators: readIndicators(),
    model,
  };
}

function applyAnalysis() {
  const options = getOptions();
  const analysis = analyzeMarket(state.bars, state.higherBars, state.quote, options);
  analysis.livePlan = analysis.plan;
  const scopeKey = [state.symbol, options.interval, options.signalMode, options.direction].join(":");
  const key = signalPlanKey(state.symbol, options, analysis);
  if (key) {
    state.signalPlan = freezeSignalPlan(
      state.signalPlans.get(scopeKey), key, analysis.plan, analysis.readout?.lastClosedBar,
    );
    state.signalPlans.set(scopeKey, state.signalPlan);
  } else {
    state.signalPlans.delete(scopeKey);
    state.signalPlan = null;
  }
  analysis.signalTriggerBar = state.signalPlan?.triggerBar || analysis.readout?.lastClosedBar || null;
  if (state.signalPlan?.plan) analysis.plan = state.signalPlan.plan;
  state.analysis = analysis;
  const interval = el("market-interval").value;
  const models = validModel(state.learning.model) ? { [interval]: state.learning.model } : {};
  state.timeframeAnalyses = analyzeTimeframes(state.timeframeCandles, state.quote, {
    errors: state.timeframeErrors,
    indicators: readIndicators(),
    models,
    signalMode: state.signalMode,
    symbol: state.symbol,
  });
  renderTimeframeBoard();
  renderQuoteAndPlan();
  drawMarketChart(state.analysis, state.quote, state.symbol, state.assetClass,
    liveCandleBars(state.analysis.bars, state.bars, state.quote, el("market-interval").value));
  if (state.analysis.readout) {
    const options = getOptions();
    const model = validModel(options.model) ? options.model : {
      ...DEFAULT_MODEL, ...options.indicators,
      stopAtrMultiple: options.stopAtrMultiple, rewardRisk: options.rewardRisk,
    };
    window.dispatchEvent(new CustomEvent("aurelia:push-config", { detail: {
      symbol: state.symbol,
      interval: options.interval,
      mode: state.signalMode,
      model,
      autoPaperEnabled: state.autoPaper.enabled,
      direction: options.direction,
      positions: state.journal.filter(trade => trade.status === "OPEN" && trade.symbol === state.symbol).map(trade => {
        const openedAt = Date.parse(trade.openedAt);
        const signalTime = Number(String(trade.signalId || "").split(":")[2]);
        return {
          sourceId: trade.id,
          side: trade.side.toLowerCase(),
          signalAt: Number.isFinite(signalTime) && signalTime > 0 ? signalTime : openedAt,
          openedAt,
          entry: trade.entry,
          stop: trade.stop,
          target: trade.target,
          risk: Math.abs(Number(trade.entry) - Number(trade.stop)),
        };
      }),
      currentSide: state.analysis.signalSide,
      lastBarTime: Number(state.analysis.lastClosedBar?.time) || null,
    } }));
  }
}

function renderTimeframeBoard() {
  const grid = el("timeframe-grid");
  const rows = new Map(state.timeframeAnalyses.map(row => [row.interval, row]));
  const choppy = [];
  let ready = 0;
  grid.replaceChildren();
  for (const interval of ANALYSIS_INTERVALS) {
    const row = rows.get(interval);
    const card = document.createElement("button");
    card.type = "button";
    card.className = "timeframe-card";
    card.setAttribute("aria-pressed", String(el("market-interval").value === interval));
    card.setAttribute("aria-label", `${interval} timeframe analysis${row?.regime?.state === "choppy" ? ", choppy conditions" : ""}. Select to view this chart interval.`);

    const top = document.createElement("span");
    top.className = "timeframe-card-top";
    const name = document.createElement("strong");
    name.textContent = interval;
    const higher = document.createElement("small");
    higher.textContent = `CONFIRMED WITH ${row?.higherInterval || HIGHER_INTERVAL[interval]}`;
    top.append(name, higher);

    const status = document.createElement("span");
    status.className = "timeframe-card-status";
    const detail = document.createElement("span");
    detail.className = "timeframe-card-detail";
    const meta = document.createElement("span");
    meta.className = "timeframe-card-meta";

    if (row?.status === "ready") {
      ready++;
      const side = state.signalMode === "trend" ? row.analysis.watchSide : row.analysis.signalSide;
      const isChoppy = row.regime.state === "choppy";
      if (isChoppy) choppy.push(interval);
      const stateName = isChoppy ? "choppy" : ["long", "short"].includes(side) ? side : "wait";
      status.textContent = isChoppy ? "CHOPPY · WAIT" : side === "long" ? "BULLISH" : side === "short" ? "BEARISH" : "WAIT";
      card.dataset.state = stateName;
      const bias = row.analysis.readout.bias.toUpperCase();
      const confluence = row.analysis.readout.confluence;
      const confirmation = confluence.selected
        ? `${confluence.aligned}/${confluence.selected} CONFIRMATIONS` : "EMA BIAS ONLY";
      const signal = ["long", "short"].includes(side)
        ? `${side.toUpperCase()} ${state.signalMode === "trend" ? "WATCH" : "CROSS"}`
        : state.signalMode === "trend"
          ? `${bias} BIAS · NO ALIGNED WATCH · ${confirmation}`
          : `${bias} BIAS · NO FRESH EMA CROSS · ${confirmation}`;
      detail.textContent = `Aurelia ${signal} · T1 Goldsky marker ${row.goldskyMarker || "N/A"}`;
      const efficiency = row.regime.efficiency === null ? "—" : `${(row.regime.efficiency * 100).toFixed(0)}%`;
      const higherBias = row.analysis.readout.indicators.higher.replace("Higher-timeframe ", "");
      meta.textContent = `${row.learned ? "LEARNED" : "BASELINE"} · EMA ${row.model.fast}/${row.model.slow} · ${row.higherInterval} ${higherBias} · EFFICIENCY ${efficiency}`;
    } else {
      const unavailable = row?.status === "unavailable";
      card.dataset.state = unavailable ? "unavailable" : "building";
      status.textContent = unavailable ? "DATA UNAVAILABLE" : "BUILDING HISTORY";
      detail.textContent = unavailable ? "This timeframe could not be loaded; other scans continue." : "Waiting for enough closed candles.";
      meta.textContent = `EMA ${DEFAULT_MODEL.fast}/${DEFAULT_MODEL.slow} · ${row?.higherInterval || HIGHER_INTERVAL[interval]} confirmation`;
    }

    card.append(top, status, detail, meta);
    card.addEventListener("click", () => {
      const select = el("market-interval");
      if (select.value === interval) return;
      select.value = interval;
      loadAnalysis();
    });
    grid.append(card);
  }

  el("timeframe-scan-status").textContent = state.timeframeAnalyses.length ? `${ready}/${ANALYSIS_INTERVALS.length} READY` : "SCANNING ALL TIMEFRAMES";
  const alert = el("choppy-alert");
  alert.hidden = choppy.length === 0;
  if (choppy.length) {
    el("choppy-alert-title").textContent = choppy.length === ANALYSIS_INTERVALS.length
      ? "CHOPPY CONDITIONS · ALL TIMEFRAMES"
      : `CHOPPY CONDITIONS · ${choppy.join(" · ")}`;
    el("choppy-alert-copy").textContent = "Price is moving back and forth with little net progress. Signals may flip quickly. Wait for a closed-candle confirmation; this warning does not pause the dashboard or block controls.";
  }
}

function setFeedStatus(stateName, text) {
  const node = el("market-feed-status");
  node.dataset.state = stateName;
  node.textContent = text;
}

function metricSummary(row) {
  if (!row || row.expectancyR === null) return "Not enough completed trades";
  const sign = row.expectancyR > 0 ? "+" : "";
  const winRate = row.winRate === null ? "—" : `${(100 * row.winRate).toFixed(1)}% wins`;
  const profitFactor = Number.isFinite(row.profitFactor) ? row.profitFactor.toFixed(2)
    : row.profitFactor === Infinity ? "∞" : "—";
  return `${row.trades} trades · ${row.wins} wins · ${winRate} · ${sign}${row.expectancyR.toFixed(2)}R avg · PF ${profitFactor} · ${row.maxDrawdownR.toFixed(2)}R drawdown`;
}

function renderLearning() {
  const result = state.learning.result;
  const status = state.learning.busy ? "LEARNING" : result?.promoted ? "PAPER MODEL ACTIVE"
    : result?.status === "insufficient" ? "NEEDS MORE DATA" : result?.status === "error" ? "BASELINE RECOVERY" : "BASELINE ACTIVE";
  const statusNode = el("learning-status");
  statusNode.dataset.state = state.learning.busy ? "working" : result?.promoted ? "ready" : "fallback";
  statusNode.textContent = status;
  el("learning-message").textContent = result?.reason || "Load a market to test entry, stop, and target settings on historical candles.";
  const params = result?.params || state.learning.model || DEFAULT_MODEL;
  const filters = [params.useMacd && "MACD", params.useRsi && "RSI", params.useHigherTimeframe && "higher timeframe", params.useBollinger && "Bollinger"].filter(Boolean);
  el("learning-params").textContent = `EMA ${params.fast}/${params.slow} cross · stop ${params.stopAtrMultiple}× ATR(14) · target ${params.rewardRisk}R · ${filters.length ? filters.join(" + ") : "EMA only"}`;
  const validation = result?.candidate?.validation || result?.baseline?.validation || result?.validation;
  const test = result?.candidate?.test || result?.baseline?.test || result?.test;
  el("learning-validation").textContent = metricSummary(validation);
  el("learning-test").textContent = metricSummary(test);
  const feedback = result?.paper;
  el("learning-feedback").textContent = feedback?.trades
    ? `${feedback.trades} closed paper trades · ${feedback.averagePct > 0 ? "+" : ""}${feedback.averagePct.toFixed(2)}% average`
    : "No paper feedback for this candidate yet";
  const splits = result?.splits;
  el("learning-window").textContent = splits
    ? `${splits.train[1]} train · ${splits.validation[1] - splits.validation[0]} validate · ${splits.test[1] - splits.test[0]} final test candles`
    : "Waiting for historical candles";
  el("learn-now").disabled = state.learning.busy || !state.bars.length;
  el("risk-atr").disabled = Boolean(state.learning.model);
  el("risk-reward").disabled = Boolean(state.learning.model);
  renderHealingStatus();
}

function renderAutoPaperStatus() {
  const node = el("auto-paper-status");
  if (!node) return;
  const interval = el("market-interval").value;
  const open = state.journal.filter(trade => trade.automatic && trade.status === "OPEN"
    && trade.symbol === state.symbol && trade.interval === interval).length;
  const allOpen = state.journal.filter(trade => trade.status === "OPEN").length;
  const message = !state.autoPaper.enabled ? "AUTO PAPER OFF"
    : el("analysis-direction").value !== "auto" ? "PAUSED · FOLLOW SIGNAL"
      : allOpen >= MAX_OPEN_AUTO_PAPER ? `ON · ${allOpen} OPEN · CAP REACHED`
        : `ON · ${open} OPEN · SCANNING FOR SIGNALS`;
  node.dataset.state = !state.autoPaper.enabled ? "off" : allOpen >= MAX_OPEN_AUTO_PAPER ? "held" : "on";
  node.textContent = message;
}

function runLearning(force = false) {
  if (state.learning.busy || !state.bars.length || !state.higherBars.length) return;
  const interval = el("market-interval").value;
  const higherInterval = higherTimeframeFor(interval);
  const latest = closedBars(state.bars).at(-1)?.time || "none";
  const signature = `${state.symbol}:${interval}:${latest}:${JSON.stringify(readIndicators())}`;
  if (!force && signature === state.learning.signature) return;
  state.learning.busy = true;
  renderLearning();
  try {
    const result = learnStrategy(state.bars, state.higherBars, {
      symbol: state.symbol, interval, higherInterval, indicators: readIndicators(), paperTrades: state.journal,
    });
    state.learning.result = result;
    state.learning.model = result.promoted && validModel(result.params) ? result.params : null;
    if (state.learning.model) {
      el("risk-atr").value = state.learning.model.stopAtrMultiple;
      el("risk-reward").value = state.learning.model.rewardRisk;
    }
    state.learning.signature = signature;
  } catch (error) {
    state.learning.model = null;
    state.learning.result = { status: "error", promoted: false, reason: `Learning failed safely: ${error.message}` };
    state.learning.signature = signature;
  }
  state.learning.busy = false;
  renderLearning();
  applyAnalysis();
  runHistoricalReplay();
}

function renderHistoricalReplay() {
  const result = state.historicalReplay.result;
  const list = el("history-replay-list");
  list.replaceChildren();
  if (!result) {
    el("historical-replay-summary").textContent = `Historical replay (${state.symbol} · ${el("market-interval").value}): loading available candle history.`;
    el("history-replay-context").textContent = "The replay uses this market's closed candles and the selected signal settings.";
    el("history-replay-status").textContent = "Waiting for closed candles.";
    for (const id of ["history-closed", "history-open", "history-wins", "history-losses", "history-win-rate", "history-win-range", "history-average-r", "history-profit-factor", "history-drawdown"]) el(id).textContent = "—";
    return;
  }
  const summary = result.summary;
  if (result.status !== "ready" || !summary) {
    el("historical-replay-summary").textContent = `Historical replay (${state.symbol} · ${el("market-interval").value}): not enough candle history yet.`;
    el("history-replay-context").textContent = `Loaded ${result.bars} closed base candles and ${result.higherBars} higher-timeframe candles; need at least 40 and 20.`;
    el("history-replay-status").textContent = "No trades simulated because there is not enough indicator history.";
    for (const id of ["history-closed", "history-open", "history-wins", "history-losses", "history-win-rate", "history-win-range", "history-average-r", "history-profit-factor", "history-drawdown"]) el(id).textContent = "—";
    return;
  }
  const rate = summary.winRate === null ? "—" : `${summary.winRate.toFixed(1)}%`;
  const rateRange = summary.winRate95 ? `${(summary.winRate95[0] * 100).toFixed(0)}–${(summary.winRate95[1] * 100).toFixed(0)}%` : "—";
  const profitFactor = Number.isFinite(summary.profitFactor) ? summary.profitFactor.toFixed(2)
    : summary.profitFactor === Infinity ? "∞" : "—";
  const averageR = summary.averageR === null ? "—" : `${summary.averageR > 0 ? "+" : ""}${summary.averageR.toFixed(2)}R`;
  el("history-closed").textContent = summary.closed;
  el("history-open").textContent = summary.open;
  el("history-wins").textContent = summary.wins;
  el("history-losses").textContent = summary.losses;
  el("history-win-rate").textContent = rate;
  el("history-win-range").textContent = rateRange;
  el("history-average-r").textContent = averageR;
  el("history-profit-factor").textContent = profitFactor;
  el("history-drawdown").textContent = `${summary.maxDrawdownR.toFixed(2)}R`;
  el("history-replay-context").textContent = `${result.bars} closed ${el("market-interval").value} candles from ${localTime(result.startAt)} to ${localTime(result.endAt)}. ${result.mode === "trend" ? "Trend breakout" : "Strict crossover"} rules; entry at next candle open; if stop and target both hit in one candle, stop is counted first. Includes ${result.costPct.toFixed(2)}% assumed round-trip cost. The approximate 95% range is descriptive only and may understate uncertainty because trades are time-dependent and rules were selected.`;
  const sample = summary.closed
    ? `${summary.closed} closed · ${summary.wins} wins · ${summary.losses} losses · ${rate} win rate · approx. 95% range ${rateRange} · ${summary.open} open`
    : `${summary.total} historical entries · ${summary.open} still open · no closed result yet`;
  el("historical-replay-summary").textContent = `Historical replay (${state.symbol} · ${el("market-interval").value}): ${sample}`;
  el("history-replay-status").textContent = summary.total
    ? `Showing all ${result.trades.length} simulated entries. These candle-replay results are separate from the saved paper trades below.`
    : "No qualifying historical entries for these signal settings and candles.";
  const asset = selectedAsset();
  for (const trade of [...result.trades].reverse()) {
    const row = document.createElement("article");
    const isOpen = trade.status === "OPEN";
    row.className = "history-trade";
    row.dataset.result = trade.result.toLowerCase();
    const outcome = isOpen ? `OPEN · ${trade.unrealizedR > 0 ? "+" : ""}${trade.unrealizedR.toFixed(2)}R` : trade.result;
    const returnText = isOpen
      ? `Unrealized ${trade.unrealizedPct > 0 ? "+" : ""}${trade.unrealizedPct.toFixed(2)}%`
      : `${trade.pnlPct > 0 ? "+" : ""}${trade.pnlPct.toFixed(2)}% · ${trade.pnlR > 0 ? "+" : ""}${trade.pnlR.toFixed(2)}R`;
    row.append(
      makeCell(`${trade.side.toUpperCase()} · ${outcome}`, `Signal ${localTime(trade.signalAt)} · entry ${localTime(trade.openedAt)}`, true),
      makeCell("ENTRY", priceText(trade.entry, state.symbol, asset?.type)),
      makeCell(isOpen ? "STOP / TARGET" : trade.exitReason, isOpen
        ? `${priceText(trade.stop, state.symbol, asset?.type)} / ${priceText(trade.target, state.symbol, asset?.type)}`
        : `${priceText(trade.exit, state.symbol, asset?.type)} · ${localTime(trade.closedAt)}`),
      makeCell("RESULT", returnText, true),
    );
    list.append(row);
  }
}

function runHistoricalReplay(force = false) {
  if (!state.bars.length || !state.higherBars.length) return renderHistoricalReplay();
  const options = getOptions(), interval = options.interval, higherInterval = higherTimeframeFor(interval);
  const model = validModel(options.model) ? options.model : {
    ...DEFAULT_MODEL, ...options.indicators,
    stopAtrMultiple: options.stopAtrMultiple, rewardRisk: options.rewardRisk,
  };
  const base = closedBars(state.bars), higher = closedBars(state.higherBars);
  const signature = `${state.symbol}:${interval}:${state.signalMode}:${base.length}:${base.at(-1)?.time}:${higher.at(-1)?.time}:${JSON.stringify(model)}`;
  if (!force && signature === state.historicalReplay.signature) return;
  state.historicalReplay.signature = signature;
  state.historicalReplay.result = replayPaperSignals(state.bars, state.higherBars, {
    interval, higherInterval, signalMode: state.signalMode, model, maxOpenPositions: MAX_OPEN_AUTO_PAPER,
  });
  renderHistoricalReplay();
}

function renderHealingStatus() {
  const node = el("self-heal-status");
  if (!node) return;
  node.dataset.state = state.selfHealing ? state.recovery.lastError ? "recovering" : "on" : "off";
  if (!state.selfHealing) node.textContent = "SELF-HEAL OFF";
  else if (state.recovery.timer) node.textContent = `RETRYING IN ${Math.max(1, Math.ceil((state.recovery.dueAt - Date.now()) / 1000))}s`;
  else node.textContent = state.recovery.lastError ? "RECOVERY NEEDED" : "SELF-HEAL ON · MONITORING";
}

function clearRecovery() {
  if (state.recovery.timer) clearTimeout(state.recovery.timer);
  Object.assign(state.recovery, { timer: null, dueAt: 0, attempts: 0, lastError: "", retryAction: null });
  renderHealingStatus();
}

function scheduleRecovery(error, retryAction) {
  state.recovery.lastError = error?.message || "Market data unavailable";
  if (!state.selfHealing || error?.retryable === false || state.recovery.timer) {
    renderHealingStatus();
    return;
  }
  const delay = recoveryDelay(state.recovery.attempts++);
  state.recovery.dueAt = Date.now() + delay;
  state.recovery.retryAction = retryAction;
  state.recovery.timer = setTimeout(() => {
    const action = state.recovery.retryAction;
    state.recovery.timer = null;
    state.recovery.dueAt = 0;
    if (typeof action === "function") action();
  }, delay);
  renderHealingStatus();
}

function renderQuoteAndPlan() {
  const asset = selectedAsset(), quote = state.quote, analysis = state.analysis;
  if (!asset) return;
  el("instrument-title").textContent = `${asset.name} · ${asset.type}`;
  el("instrument-meta").textContent = `${asset.description || asset.name} · ${el("market-interval").selectedOptions[0]?.textContent || "15 minutes"}`;
  el("market-price").textContent = quoteIsFresh(quote) ? priceText(quote.mid || (Number(quote.bid) + Number(quote.ask)) / 2, asset.name, asset.type) : "—";
  const age = Number(quote?.quoteAgeSeconds);
  const quoteAt = quote?.timestamp || quote?.lastQuoteAt;
  el("market-price-meta").textContent = quoteIsFresh(quote) ? `${Math.max(0, Math.round(age))}s ago · ${localTime(quoteAt)}` : "No current quote";
  if (quote?.marketState === "closed") setFeedStatus("stale", "MARKET CLOSED · LAST QUOTE");
  else if (quoteIsFresh(quote)) setFeedStatus("live", `LIVE · ${Math.max(0, Math.round(age))}s OLD`);
  else setFeedStatus("stale", "QUOTE STALE");
  const source = quote?.source || asset.source || "market feed";
  el("market-source").textContent = `BiQuote feed · ${source} · ${quoteAt ? localTime(quoteAt) : "timestamp unavailable"}`;
  const options = getOptions();
  const rule = analysis?.model || { ...DEFAULT_MODEL, ...options.indicators };
  el("market-method").textContent = `${options.interval} closed candles · EMA ${rule.fast}/${rule.slow} · ${options.stopAtrMultiple} ATR stop · ${options.rewardRisk}R target`;
  if (!analysis) return;
  if (!analysis.readout) {
    el("plan-title").textContent = "Building candle history";
    el("plan-bias").dataset.side = "none";
    el("plan-bias").textContent = "NO SETUP";
    el("plan-explanation").textContent = `${analysis.reason} ${analysis.bars.length}/40 base candles and ${analysis.higher.length}/20 higher-timeframe candles loaded.`;
    for (const id of ["plan-entry", "plan-stop", "plan-target", "plan-rr"]) el(id).textContent = "—";
    for (const id of ["scenario-confluence", "scenario-trigger", "scenario-candle", "scenario-levels"]) el(id).textContent = "Waiting for enough closed candles; the feed is responding, but this instrument does not have the required history yet.";
    for (const id of ["indicator-read-ema", "indicator-read-macd", "indicator-read-rsi", "indicator-read-higher", "indicator-read-bollinger"]) {
      const node = el(id); node.textContent = "Waiting for indicator history"; node.dataset.state = "off";
    }
    setFeedStatus("info", "MORE CLOSED CANDLES NEEDED");
    el("paper-open").disabled = true;
    el("paper-open").textContent = "Log paper trade";
    return;
  }
  const plan = analysis.plan, livePlan = analysis.livePlan, signal = analysis.signalSide;
  const selectedSide = options.direction === "auto" ? options.signalMode === "trend" ? analysis.watchSide : signal : options.direction;
  const isWatch = options.direction === "auto" && options.signalMode === "trend" && selectedSide !== "none";
  const isEntrySignal = options.direction === "auto" && options.signalMode === "strict" && signal !== "none";
  const hasSide = ["long", "short"].includes(selectedSide);
  el("plan-title").textContent = hasSide
    ? `${selectedSide === "long" ? "Long" : "Short"} ${isWatch ? "trend watch" : isEntrySignal ? "entry signal" : "scenario"}`
    : options.signalMode === "trend" ? "WAIT · mixed confirmations" : "WAIT · no fresh EMA cross";
  el("plan-bias").dataset.side = hasSide ? isWatch ? "scenario" : selectedSide : "none";
  el("plan-bias").textContent = hasSide ? isWatch ? `WATCH ${selectedSide.toUpperCase()}` : isEntrySignal ? `${selectedSide.toUpperCase()} SIGNAL` : `${selectedSide.toUpperCase()} SCENARIO` : "WAIT";
  const last = analysis.signalTriggerBar || analysis.readout.lastClosedBar;
  const priceTrigger = selectedSide === "long"
    ? `a candle close above ${priceText(last.high, state.symbol, state.assetClass)}`
    : selectedSide === "short" ? `a candle close below ${priceText(last.low, state.symbol, state.assetClass)}` : "a new aligned signal";
  const explanation = isWatch
    ? `${analysis.reason} Next check: ${priceTrigger}. This is a watch, not an order or a promise.`
    : !isEntrySignal && plan && options.direction !== "auto"
      ? `Hypothetical ${plan.side} scenario at the live ${plan.side === "long" ? "ask" : "bid"}; it is not an entry signal.`
      : analysis.reason;
  const priceNote = state.signalPlan?.plan === plan
    ? " Reference levels are fixed for this setup; paper logging uses the current live quote."
    : "";
  el("plan-explanation").textContent = `${explanation}${priceNote}`;
  el("plan-entry").textContent = plan ? priceText(plan.entry, asset.name, asset.type) : "—";
  el("plan-stop").textContent = plan ? priceText(plan.stop, asset.name, asset.type) : "—";
  el("plan-target").textContent = plan ? priceText(plan.target, asset.name, asset.type) : "—";
  el("plan-rr").textContent = plan ? `1 : ${plan.rewardRisk.toFixed(2)}R` : "—";
  const readout = analysis.readout, selected = options.indicators;
  const readouts = [
    ["indicator-read-ema", readout.indicators.ema, true],
    ["indicator-read-macd", readout.indicators.macd, selected.useMacd],
    ["indicator-read-rsi", readout.indicators.rsi, selected.useRsi],
    ["indicator-read-higher", readout.indicators.higher, selected.useHigherTimeframe],
    ["indicator-read-bollinger", readout.indicators.bollinger, selected.useBollinger],
  ];
  for (const [id, text, enabled] of readouts) {
    const node = el(id);
    node.textContent = `${enabled ? "ON" : "OFF"} · ${text}`;
    node.dataset.state = enabled ? /bullish/.test(text) ? "bullish" : /bearish/.test(text) ? "bearish" : "neutral" : "off";
  }
  const { aligned, selected: selectedCount } = readout.confluence;
  el("scenario-confluence").textContent = selectedCount
    ? `${aligned}/${selectedCount} selected align; Trend watch needs ${readout.confluence.minimum} · ${readout.bias} bias`
    : `EMA-only ${readout.bias} bias · no extra confirmations selected`;
  el("scenario-trigger").textContent = isEntrySignal
    ? `${selectedSide === "long" ? "Bullish" : "Bearish"} entry cross confirmed on the latest closed candle.`
    : isWatch ? `Trend watch active. Wait for ${priceTrigger} before treating this as a trigger.`
      : `No ${options.signalMode === "strict" ? "fresh EMA cross" : "aligned trend watch"}. Current EMA bias: ${readout.bias}.`;
  el("scenario-candle").textContent = `Next-candle scenarios: bullish only after a close above ${priceText(last.high, state.symbol, state.assetClass)}; bearish only after a close below ${priceText(last.low, state.symbol, state.assetClass)}; otherwise wait for confirmation.`;
  el("scenario-levels").textContent = plan
    ? `Selected ${plan.side} scenario: entry ${priceText(plan.entry, state.symbol, state.assetClass)} · stop ${priceText(plan.stop, state.symbol, state.assetClass)} · target ${priceText(plan.target, state.symbol, state.assetClass)}.`
    : options.signalMode === "trend" ? "No watch levels while the selected confirmations are mixed. The monitor will update automatically." : "No entry levels yet. The monitor waits for a fresh, filtered EMA cross.";
  const active = state.journal.some(trade => trade.status === "OPEN" && trade.symbol === state.symbol);
  el("paper-open").disabled = !livePlan || !quoteIsFresh(quote) || active;
  el("paper-open").textContent = active ? "Paper trade already open" : "Log paper at live quote";
  renderAutoPaperStatus();
}

function drawMarketChart(analysis, quote, symbol, type, chartRows = null) {
  const svg = el("market-chart"), empty = el("market-chart-empty");
  svg.replaceChildren();
  const bars = (chartRows || analysis?.bars || []).slice(-72), plan = analysis?.plan;
  const interval = el("market-interval").value;
  const goldsky = symbol === "BTCUSD" ? t1GoldskySignals(analysis?.bars || [], interval) : [];
  renderGoldskyResults(symbol, interval, analysis?.bars || [], goldsky);
  const showGoldsky = symbol === "BTCUSD" && Boolean(analysis?.bars?.length);
  const goldskyLegend = el("goldsky-marker-legend");
  goldskyLegend.hidden = !showGoldsky;
  goldskyLegend.textContent = `T1 Goldsky ALB BUY/SELL · BTCUSD ${interval}`;
  const compact = matchMedia("(max-width: 680px)").matches;
  svg.setAttribute("viewBox", `0 0 ${compact ? 700 : 960} 390`);
  if (bars.length < 2) {
    svg.classList.remove("has-data");
    empty.textContent = "Waiting for enough closed candles to draw the selected market.";
    return;
  }
  svg.classList.add("has-data");
  const left = compact ? 104 : 58, right = compact ? 500 : 850, top = 18, bottom = 324;
  const levels = [plan?.entry, plan?.stop, plan?.target, quoteIsFresh(quote) ? Number(quote.mid) : null].filter(Number.isFinite);
  const values = bars.flatMap(bar => [bar.high, bar.low]).concat(levels);
  let min = Math.min(...values), max = Math.max(...values);
  const pad = Math.max((max - min) * 0.08, max * 0.0002);
  min -= pad; max += pad;
  const y = value => bottom - (value - min) / (max - min || 1) * (bottom - top);
  const step = (right - left) / bars.length, bodyWidth = Math.max(3, Math.min(8, step * 0.58));
  for (let i = 0; i <= 4; i++) {
    const gy = top + i * (bottom - top) / 4;
    const price = max - i * (max - min) / 4;
    svg.append(svgEl("line", { x1: left, y1: gy, x2: right, y2: gy, class: "chart-grid" }));
    svg.append(svgEl("text", { x: left - 7, y: gy + 3, "text-anchor": "end", class: "chart-axis" }, priceText(price, symbol, type)));
  }
  bars.forEach((bar, i) => {
    const x = left + (i + 0.5) * step;
    const up = bar.close >= bar.open;
    const group = svgEl("g");
    group.setAttribute("class", bar.isOpen ? "candle-forming" : "");
    group.append(svgEl("title", {}, `${bar.isOpen ? "LIVE FORMING · excluded from signals · " : ""}${new Date(bar.time).toLocaleString()} · O ${bar.open} H ${bar.high} L ${bar.low} C ${bar.close}`));
    group.append(svgEl("line", { x1: x, y1: y(bar.high), x2: x, y2: y(bar.low), class: up ? "candle-up" : "candle-down", "stroke-width": 1.2 }));
    const topY = y(Math.max(bar.open, bar.close)), height = Math.max(1, Math.abs(y(bar.open) - y(bar.close)));
    group.append(svgEl("rect", { x: x - bodyWidth / 2, y: topY, width: bodyWidth, height, class: up ? "candle-up" : "candle-down", rx: 0.6 }));
    svg.append(group);
  });
  if (showGoldsky) {
    const visible = new Map(bars.map((bar, index) => [Number(bar.time), { bar, index }]));
    for (const event of goldsky) {
      const row = visible.get(Number(event.timestamp_ms));
      if (!row || !["BUY", "SELL"].includes(event.side)) continue;
      const buy = event.side === "BUY", x = left + (row.index + 0.5) * step;
      const markerY = Math.max(top + 7, Math.min(bottom - 7, y(buy ? row.bar.low : row.bar.high) + (buy ? 9 : -9)));
      const points = buy
        ? `M${x},${markerY - 5} L${x - 5},${markerY + 4} L${x + 5},${markerY + 4} Z`
        : `M${x - 5},${markerY - 4} L${x + 5},${markerY - 4} L${x},${markerY + 5} Z`;
      const marker = svgEl("g", { class: `goldsky-marker ${buy ? "buy" : "sell"}` });
      marker.append(svgEl("title", {}, `T1 Goldsky ALB ${event.side} · ${localTime(event.at)} · ${priceText(event.price, symbol, type)} · ${event.trigger.replaceAll("_", " ")}`));
      marker.append(svgEl("path", { d: points, fill: event.color, stroke: buy ? "#07100e" : "#ff867c", "stroke-width": 1 }));
      svg.append(marker);
    }
  }
  const labels = [[plan?.entry, "entry", "ENTRY"], [plan?.stop, "stop", "STOP"], [plan?.target, "target", "TARGET"], [quoteIsFresh(quote) ? Number(quote.mid) : null, "current", "LIVE"]]
    .filter(([value]) => Number.isFinite(value))
    .map(([value, cls, label]) => ({ value, cls, label, levelY: y(value) }))
    .sort((a, b) => a.levelY - b.levelY);
  const labelGap = compact ? 22 : 16, minLabelY = top + 6, maxLabelY = bottom - 4;
  labels.forEach((row, i) => {
    row.labelY = Math.max(minLabelY, Math.min(maxLabelY, row.levelY));
    if (i) row.labelY = Math.max(row.labelY, labels[i - 1].labelY + labelGap);
  });
  const overflow = Math.max(0, labels.at(-1)?.labelY - maxLabelY || 0);
  const underflow = Math.max(0, minLabelY - (labels[0]?.labelY - overflow || minLabelY));
  for (const row of labels) {
    row.labelY -= overflow;
    row.labelY += underflow;
    const color = { entry: "#c7ddd6", stop: "#ff867c", target: "#72f2c1", current: "#e8bb70" }[row.cls];
    svg.append(svgEl("line", { x1: left, y1: row.levelY, x2: right, y2: row.levelY, class: `level-${row.cls}` }));
    if (Math.abs(row.labelY - row.levelY) > 4) svg.append(svgEl("line", { x1: right, y1: row.levelY, x2: right + 5, y2: row.labelY, stroke: color, "stroke-width": 1 }));
    svg.append(svgEl("text", { x: right + 8, y: row.labelY + 3, class: `level-label label-${row.cls}` }, `${row.label} ${priceText(row.value, symbol, type)}`));
  }
  const first = bars[0], last = bars.at(-1);
  svg.append(svgEl("text", { x: left, y: 350, class: "chart-axis" }, new Date(first.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })));
  svg.append(svgEl("text", { x: right, y: 350, "text-anchor": "end", class: "chart-axis" }, last.isOpen ? "LIVE · FORMING" : new Date(last.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })));
}

async function getJson(url) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) {
    const error = new Error(`Market feed returned ${response.status}.`);
    error.retryable = response.status === 429 || response.status >= 500;
    throw error;
  }
  return response.json();
}

function candleUrl(symbol, interval) {
  const url = new URL(`${API}/${encodeURIComponent(symbol)}/ohlc`);
  url.search = new URLSearchParams({ interval, limit: "1000" });
  return url;
}

function quoteUrl(symbols) {
  const url = new URL(`${API}/latest`);
  for (const symbol of symbols) url.searchParams.append("symbols", symbol);
  return url;
}

function clearAnalysis(message = "Loading closed candles and current quote.") {
  state.quote = null;
  state.bars = [];
  state.higherBars = [];
  state.analysis = null;
  state.signalPlan = null;
  el("market-price").textContent = "—";
  el("market-price-meta").textContent = "No quote yet";
  el("instrument-meta").textContent = message;
  el("plan-title").textContent = "Waiting for analysis";
  el("plan-bias").dataset.side = "none";
  el("plan-bias").textContent = "NO SETUP";
  el("plan-explanation").textContent = message;
  for (const id of ["plan-entry", "plan-stop", "plan-target", "plan-rr"]) el(id).textContent = "—";
  for (const id of ["indicator-read-ema", "indicator-read-macd", "indicator-read-rsi", "indicator-read-higher", "indicator-read-bollinger"]) {
    const node = el(id); node.textContent = "Waiting for closed candles"; node.dataset.state = "off";
  }
  for (const id of ["scenario-confluence", "scenario-trigger", "scenario-candle", "scenario-levels"]) el(id).textContent = message;
  el("paper-open").disabled = true;
  el("paper-open").textContent = "Log paper trade";
  el("market-chart").replaceChildren();
  el("market-chart").classList.remove("has-data");
  el("market-chart-empty").textContent = message;
  renderGoldskyResults(state.symbol, el("market-interval").value, [], []);
  renderAutoPaperStatus();
}

async function loadAnalysis() {
  if (!state.symbol) return;
  if (navigator.onLine === false) {
    setFeedStatus("offline", "OFFLINE · LAST DATA KEPT");
    return;
  }
  const requestId = ++state.requestId;
  const interval = el("market-interval").value;
  const marketKey = `${state.symbol}:${interval}`;
  if (state.timeframeSymbol !== state.symbol) {
    state.timeframeSymbol = state.symbol;
    state.signalPlans.clear();
    state.timeframeCandles = {};
    state.timeframeErrors = {};
    state.timeframeAnalyses = [];
    renderTimeframeBoard();
  }
  const marketChanged = state.learning.marketKey !== marketKey;
  if (marketChanged) {
    Object.assign(state.learning, { marketKey, signature: "", model: null, result: null });
    state.autoPaper.initialized = false;
    state.historicalReplay = { signature: "", result: null };
    renderHistoricalReplay();
    renderLearning();
  }
  const button = el("market-refresh");
  button.disabled = true;
  button.textContent = "Updating…";
  el("instrument-title").textContent = `${state.symbol} · ${state.assetClass}`;
  setFeedStatus("loading", "UPDATING MARKET DATA");
  el("timeframe-scan-status").textContent = "UPDATING ALL FIVE";
  if (marketChanged || !state.analysis) clearAnalysis();
  const higherInterval = higherTimeframeFor(interval);
  try {
    const [candleResults, quotes] = await Promise.all([
      Promise.allSettled(CANDLE_INTERVALS.map(async frame => ({ frame, data: await getJson(candleUrl(state.symbol, frame)) }))),
      getJson(quoteUrl([state.symbol])),
    ]);
    if (requestId !== state.requestId) return;
    const candles = {}, errors = {};
    for (let index = 0; index < CANDLE_INTERVALS.length; index++) {
      const frame = CANDLE_INTERVALS[index], result = candleResults[index];
      if (result.status === "fulfilled") candles[frame] = result.value.data;
      else errors[frame] = result.reason;
    }
    state.timeframeCandles = candles;
    state.timeframeErrors = errors;
    const fetchedQuote = quotes[state.symbol] || Object.values(quotes)[0] || null;
    state.quote = fetchedQuote ? { ...fetchedQuote, localReceivedAt: Date.now() }
      : state.quoteBySymbol[state.symbol] || null;
    if (fetchedQuote) state.quoteBySymbol[state.symbol] = state.quote;
    const timeframeModels = validModel(state.learning.model) ? { [interval]: state.learning.model } : {};
    state.timeframeAnalyses = analyzeTimeframes(candles, state.quote, {
      errors,
      indicators: readIndicators(),
      models: timeframeModels,
      signalMode: state.signalMode,
      symbol: state.symbol,
    });
    renderTimeframeBoard();
    if (errors[interval] || errors[higherInterval]) throw errors[interval] || errors[higherInterval];
    state.bars = candles[interval]?.bars || [];
    state.higherBars = candles[higherInterval]?.bars || [];
    state.lastGoodAt = Date.now();
    applyAnalysis();
    clearRecovery();
    runLearning();
    runHistoricalReplay();
    processAutoPaperSignal();
  } catch (error) {
    if (requestId !== state.requestId) return;
    const hasSnapshot = state.bars.length > 1 && state.higherBars.length > 1;
    const retrying = state.selfHealing && error?.retryable !== false;
    if (hasSnapshot) {
      applyAnalysis();
      const savedAt = state.lastGoodAt ? new Date(state.lastGoodAt).toLocaleTimeString() : "unknown time";
      el("instrument-meta").textContent = `${el("instrument-meta").textContent} · last good update ${savedAt}`;
      setFeedStatus("stale", retrying ? "FEED ISSUE · KEEPING LAST DATA · RETRY SCHEDULED" : "FEED ISSUE · LAST DATA KEPT");
    } else {
      setFeedStatus("error", retrying ? "FEED UNAVAILABLE · RETRY SCHEDULED" : "FEED UNAVAILABLE · TRY REFRESH");
      clearAnalysis(error instanceof TypeError ? "Could not reach the market feed. Your last saved paper history is untouched; try again when connected." : error.message);
    }
    scheduleRecovery(error, loadAnalysis);
  } finally {
    if (requestId === state.requestId) {
      state.lastAnalysisAt = Date.now();
      button.disabled = false;
      button.textContent = "Refresh analysis";
    }
  }
}

function makeCell(title, detail, result = null) {
  const cell = document.createElement("div"), strong = document.createElement("strong"), small = document.createElement("small");
  strong.textContent = title;
  small.textContent = detail;
  if (result) cell.className = "journal-result";
  cell.append(strong, small);
  return cell;
}

function renderGoldskyResults(symbol, interval, bars, events) {
  const summary = summarizeGoldskySignals(events);
  const available = symbol === "BTCUSD" && bars.length > 0;
  const signedPct = value => `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
  el("goldsky-closed").textContent = summary.closed;
  el("goldsky-open").textContent = summary.open;
  el("goldsky-wins").textContent = summary.wins;
  el("goldsky-losses").textContent = summary.losses;
  el("goldsky-flats").textContent = summary.flats;
  el("goldsky-rate").textContent = summary.winRate === null ? "—" : `${summary.winRate.toFixed(1)}%`;
  el("goldsky-return").textContent = signedPct(summary.returnSumPct);
  el("goldsky-average").textContent = summary.averagePct === null ? "—" : signedPct(summary.averagePct);
  el("goldsky-profit-factor").textContent = Number.isFinite(summary.profitFactor) ? summary.profitFactor.toFixed(2)
    : summary.profitFactor === Infinity ? "∞" : "—";
  el("goldsky-sample-summary").textContent = available
    ? `T1 Goldsky sample (${symbol} · ${interval}): ${summary.closed} closed BUY→SELL pairs · ${summary.winRate === null ? "—" : `${summary.winRate.toFixed(1)}%`} wins · ${summary.open} open BUY.`
    : `T1 Goldsky sample: waiting for BTCUSD ${interval} closed candles.`;
  el("goldsky-note").textContent = available
    ? `Only T1 Goldsky ALB markers from ${bars.length} loaded closed candles are counted. Pair returns use the BUY and SELL candle closes; gross return sum excludes fees, slippage, and position sizing. These are marker-based simulations, not saved or executed trades.`
    : "Select BTCUSD and load closed candle history to see T1 Goldsky marker results. Paper-journal trades and the separate 5-minute EMA/ATR replay are excluded.";
  const list = el("goldsky-results-list");
  list.replaceChildren();
  const pairs = pairGoldskySignals(events).slice(-30).reverse();
  if (!pairs.length) {
    const empty = document.createElement("div");
    empty.className = "goldsky-results-empty";
    empty.textContent = available ? "No T1 Goldsky BUY→SELL pair in this candle window yet." : "Select BTCUSD to load T1 Goldsky results.";
    list.append(empty);
  }
  for (const pair of pairs) {
    const row = document.createElement("article"), result = document.createElement("strong"), detail = document.createElement("small");
    row.className = "goldsky-result-row";
    row.dataset.result = pair.result.toLowerCase();
    result.textContent = pair.exit ? `${pair.result} · ${signedPct(pair.pnlPct)}` : "OPEN BUY";
    detail.textContent = `${localTime(pair.entry.at)} · BUY ${priceText(pair.entry.price, symbol, "Crypto")}`
      + (pair.exit ? ` → ${localTime(pair.exit.at)} · SELL ${priceText(pair.exit.price, symbol, "Crypto")}` : " · awaiting SELL marker");
    row.append(result, detail);
    list.append(row);
  }
}

function renderJournal() {
  const summary = summarizeJournal(state.journal);
  const robot = summary.robot;
  const interval = el("market-interval").value;
  const selectedRobot = summarizeJournal(state.journal.filter(trade => trade.automatic
    && trade.symbol === state.symbol && trade.interval === interval)).robot;
  el("journal-closed").textContent = summary.closed;
  el("journal-wins").textContent = summary.wins;
  el("journal-losses").textContent = summary.losses;
  el("journal-rate").textContent = summary.winRate === null ? "—" : `${summary.winRate.toFixed(1)}%`;
  el("journal-pnl").textContent = `${summary.netPct > 0 ? "+" : ""}${summary.netPct.toFixed(2)}%`;
  el("journal-open-count").textContent = `${summary.open} open paper position${summary.open === 1 ? "" : "s"}`;
  el("robot-closed").textContent = robot.closed;
  el("robot-manual-closed").textContent = robot.manualClosed;
  el("robot-wins").textContent = robot.wins;
  el("robot-losses").textContent = robot.losses;
  el("robot-open").textContent = robot.open;
  el("robot-rate").textContent = robot.winRate === null ? "—" : `${robot.winRate.toFixed(1)}%`;
  el("robot-average-r").textContent = robot.averageR === null ? "—" : `${robot.averageR > 0 ? "+" : ""}${robot.averageR.toFixed(2)}R`;
  el("robot-profit-factor").textContent = Number.isFinite(robot.profitFactor) ? robot.profitFactor.toFixed(2)
    : robot.profitFactor === Infinity ? "∞" : "—";
  el("robot-drawdown").textContent = `${robot.maxDrawdownR.toFixed(2)}R`;
  el("robot-note").textContent = robot.closed
    ? `${robot.closed} automatic stop/target exits across this browser. ${robot.manualClosed} automatic entries were closed manually and are excluded from robot win rate. Current ${state.symbol} ${interval}: ${selectedRobot.closed} system exits, ${selectedRobot.open} open.`
    : robot.manualClosed
      ? `${robot.manualClosed} automatic entries were closed manually; no automatic stop/target result is available yet. Manual closes are tracked separately and excluded from robot win rate.`
      : `No automatic robot trades have closed at a stop or target yet. The robot follows ${state.symbol} ${interval} while this page is open and records each qualified closed-candle entry.`;
  const list = el("journal-list");
  list.replaceChildren();
  const trades = [...state.journal].sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt)).slice(0, 100);
  if (!trades.length) {
    const empty = document.createElement("div");
    empty.className = "journal-empty";
    empty.textContent = "No paper trades yet. Analyze an instrument, then choose “Log paper trade” to start a local practice record.";
    list.append(empty);
  }
  for (const trade of trades) {
    const row = document.createElement("article");
    const pnl = Number(trade.pnlPct);
    const result = trade.status === "OPEN" ? "open" : pnl > 0 ? "win" : pnl < 0 ? "loss" : "flat";
    row.className = "journal-row";
    row.dataset.result = result;
    const pnlR = trade.status === "OPEN" ? null : tradeResultR(trade);
    const outcome = trade.status === "OPEN" ? "OPEN"
      : `${pnl > 0 ? "WIN" : pnl < 0 ? "LOSS" : "FLAT"} ${pnl > 0 ? "+" : ""}${pnl.toFixed(2)}%${Number.isFinite(pnlR) ? ` · ${pnlR > 0 ? "+" : ""}${pnlR.toFixed(2)}R` : ""}`;
    row.append(
      makeCell(`${trade.symbol} · ${trade.assetClass}`, `${trade.automatic ? `AUTO PAPER · ${trade.signalType || "signal"} · ` : ""}${trade.description} · ${localTime(trade.openedAt)}`),
      makeCell(`${trade.side.toUpperCase()} · ${trade.status}`, `Entry ${priceText(trade.entry, trade.symbol, trade.assetClass)}`),
      makeCell("STOP", priceText(trade.stop, trade.symbol, trade.assetClass)),
      makeCell("TARGET", priceText(trade.target, trade.symbol, trade.assetClass)),
      makeCell(outcome, trade.status === "OPEN" ? "Waiting for a level" : `${trade.exitReason} · ${localTime(trade.closedAt)}`, true),
    );
    if (trade.status === "OPEN") {
      const close = document.createElement("button");
      close.className = "journal-close";
      close.type = "button";
      close.textContent = "Close at quote";
      close.addEventListener("click", () => closePaperTrade(trade.id));
      row.append(close);
    }
    list.append(row);
  }
  const openForSymbol = state.journal.some(trade => trade.status === "OPEN" && trade.symbol === state.symbol);
  el("paper-open").disabled = !state.analysis?.plan || !quoteIsFresh(state.quote) || openForSymbol;
  el("paper-open").textContent = openForSymbol ? "Paper trade already open" : "Log paper trade";
  renderAutoPaperStatus();
}

function recordPaperTrade(plan, automatic = false, metadata = {}) {
  const asset = selectedAsset(), quote = state.quote;
  const hasOpenTrade = state.journal.some(row => row.status === "OPEN" && row.symbol === state.symbol);
  const riskValid = plan && (plan.side === "long"
    ? plan.stop < plan.entry && plan.target > plan.entry
    : plan.side === "short" && plan.stop > plan.entry && plan.target < plan.entry);
  if (!asset || !riskValid || !quoteIsFresh(quote) || (!automatic && hasOpenTrade)
    || automatic && metadata.signalId && state.journal.some(row => row.signalId === metadata.signalId)) return false;
  if (state.journal.filter(row => row.status === "OPEN").length >= MAX_OPEN_AUTO_PAPER) {
    setFeedStatus("stale", "AUTO PAPER OPEN-POSITION CAP REACHED");
    return false;
  }
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  const interval = el("market-interval").value;
  const model = validModel(state.learning.model) ? state.learning.model
    : { ...DEFAULT_MODEL, ...readIndicators(), stopAtrMultiple: plan.stopAtrMultiple, rewardRisk: plan.rewardRisk };
  state.journal.push({
    id, symbol: asset.name, description: asset.description || asset.name, assetClass: asset.type,
    side: plan.side.toUpperCase(), entry: plan.entry, stop: plan.stop, target: plan.target,
    interval, signalId: automatic ? metadata.signalId || null : null,
    signalType: automatic ? metadata.signalType || "fresh EMA crossover" : "manual",
    automatic, learningKey: modelKey(asset.name, interval, model), learningParams: { ...model },
    openedAt: new Date().toISOString(), status: "OPEN", exit: null, closedAt: null, pnlR: null,
    pnlPct: null, exitReason: null,
  });
  if (automatic) announceTradeEvent("ENTRY", state.journal.at(-1),
    `${plan.side.toUpperCase()} paper entry at ${priceText(plan.entry, state.symbol, asset.type)}`);
  saveJournal();
  renderJournal();
  setFeedStatus("live", automatic ? "AUTO PAPER ENTRY SAVED" : "PAPER TRADE SAVED IN THIS BROWSER");
  if (automatic) state.autoPaper.message = `AUTO PAPER · ${plan.side.toUpperCase()} POSITION OPEN`;
  renderAutoPaperStatus();
  applyAnalysis();
  return true;
}

function logPaperTrade() {
  recordPaperTrade(state.analysis?.livePlan, false);
}

function announceSignal(side, barTime, current = false) {
  const interval = el("market-interval").value;
  window.dispatchEvent(new CustomEvent("aurelia:signal", { detail: {
    type: "SIGNAL",
    title: `${state.symbol} ${side.toUpperCase()} fresh EMA signal`,
    body: `${current ? "Current" : "New"} ${interval} closed-candle EMA signal. Paper only, not a prediction or order.`,
    tag: `aurelia-${state.symbol}-${interval}-signal-${barTime}`,
  } }));
}

function announceTradeEvent(type, trade, detail) {
  const signalTime = Number(String(trade.signalId || "").split(":")[2]);
  const openedTime = Date.parse(trade.openedAt || "");
  const eventKey = Number.isFinite(signalTime) && signalTime > 0 ? signalTime : openedTime;
  window.dispatchEvent(new CustomEvent("aurelia:signal", { detail: {
    type,
    title: `${trade.symbol} ${trade.side} ${type.replaceAll("_", " ")}`,
    body: `${detail} · paper only; no real order was placed.`,
    tag: Number.isFinite(eventKey) && trade.interval
      ? `aurelia-${trade.symbol}-${trade.interval}-${type.toLowerCase()}-${eventKey}`
      : `aurelia-${trade.id}-${type.toLowerCase()}`,
  } }));
}

function processAutoPaperSignal() {
  const analysis = state.analysis;
  const barTime = Number(analysis?.lastClosedBar?.time);
  if (!Number.isFinite(barTime)) return;
  const marketKey = `${state.symbol}:${el("market-interval").value}`;
  const firstCheck = !state.autoPaper.initialized;
  const previousBarTime = Number(state.autoPaper.lastBarTime);
  const newBar = firstCheck || barTime !== previousBarTime;
  if (firstCheck) state.autoPaper.initialized = true;
  if (newBar) {
    const strictSide = analysis.signalSide;
    if (!firstCheck && ["long", "short"].includes(strictSide)) announceSignal(strictSide, barTime);
    state.autoPaper.lastBarTime = barTime;
  }
  const side = autoPaperSignalSide(analysis, state.signalMode);
  const options = getOptions();
  const openPositions = state.journal.filter(trade => trade.status === "OPEN").length;
  const signalType = state.signalMode === "trend" ? "trend breakout" : "fresh EMA crossover";
  const signalId = side === "none" ? "" : `${marketKey}:${barTime}:${side}:${signalType}`;
  const alreadyRecorded = signalId !== "" && state.journal.some(trade => trade.signalId === signalId);
  if (!canAutoPaperEnter({
    enabled: state.autoPaper.enabled, direction: options.direction, signalSide: side,
    barTime, quote: state.quote, alreadyRecorded, openPositions,
  })) {
    state.autoPaper.message = openPositions >= MAX_OPEN_AUTO_PAPER ? "ON · OPEN PAPER LIMIT REACHED" : "ON · SCANNING FOR SIGNALS";
    renderAutoPaperStatus();
    return;
  }
  const plan = automaticPaperPlan({ ...analysis, paperEntrySide: side }, state.quote, options);
  if (!plan || !recordPaperTrade(plan, true, { signalId, signalType })) state.autoPaper.message = "ON · ENTRY SKIPPED, RISK CHECK FAILED";
  renderAutoPaperStatus();
}

async function closePaperTrade(id) {
  const trade = state.journal.find(row => row.id === id && row.status === "OPEN");
  if (!trade) return;
  try {
    const quotes = await getJson(quoteUrl([trade.symbol]));
    const quote = quotes[trade.symbol] || Object.values(quotes)[0];
    if (!quoteIsFresh(quote)) throw new Error("No fresh quote; the paper position was not closed.");
    const exit = Number(trade.side === "LONG" ? quote.bid || quote.mid : quote.ask || quote.mid);
    const pnlPct = trade.side === "LONG" ? 100 * (exit - trade.entry) / trade.entry : 100 * (trade.entry - exit) / trade.entry;
    const risk = Math.abs(Number(trade.entry) - Number(trade.stop));
    const pnlR = risk > 0 ? (trade.side === "LONG" ? exit - trade.entry : trade.entry - exit) / risk : null;
    Object.assign(trade, { exit, pnlPct, pnlR, closedAt: quote.timestamp || new Date().toISOString(), status: "CLOSED", exitReason: "MANUAL CLOSE" });
    saveJournal();
    renderJournal();
    applyAnalysis();
    state.learning.signature = "";
    runLearning(true);
  } catch (error) {
    setFeedStatus("stale", error.message);
  }
}

async function loadAssets() {
  if (navigator.onLine === false) {
    setFeedStatus("offline", "OFFLINE · LAST DATA KEPT");
    return;
  }
  try {
    const rows = await getJson(`${API}/active`);
    if (!Array.isArray(rows)) throw new Error("Market feed returned an invalid instrument list.");
    const unique = new Map();
    for (const row of rows) {
      if (["Crypto", "Forex"].includes(row.type) && row.name && !unique.has(`${row.type}:${row.name}`)) {
        unique.set(`${row.type}:${row.name}`, row);
      }
    }
    state.assets = [...unique.values()];
    clearRecovery();
    el("crypto-count").textContent = state.assets.filter(row => row.type === "Crypto").length;
    el("forex-count").textContent = state.assets.filter(row => row.type === "Forex").length;
    renderCategories();
    renderSymbols("BTCUSD");
  } catch (error) {
    setFeedStatus("error", state.selfHealing ? "INSTRUMENT LIST FAILED · RETRY SCHEDULED" : "INSTRUMENT LIST FAILED · TRY REFRESH");
    el("market-universe").textContent = error instanceof TypeError ? "Cannot reach live market feed" : error.message;
      clearAnalysis("Could not load active instruments. Your paper journal is unchanged; reconnect and refresh to try again.");
    scheduleRecovery(error, loadAssets);
  }
}

function updateClosedTrades(quotes) {
  let changed = false;
  for (const trade of state.journal) {
    if (trade.status !== "OPEN") continue;
    const exit = paperExit(trade, quotes[trade.symbol]);
    if (!exit) continue;
    Object.assign(trade, {
      exit: exit.exit,
      pnlPct: exit.pnlPct,
      pnlR: exit.pnlR,
      exitReason: exit.reason,
      closedAt: exit.closedAt,
      status: "CLOSED",
    });
    if (exit.reason === "STOP LOSS" || exit.reason === "TAKE PROFIT") {
      announceTradeEvent(exit.reason === "STOP LOSS" ? "STOP_LOSS" : "TAKE_PROFIT", trade,
        `${exit.reason} reached at ${priceText(exit.exit, trade.symbol, trade.assetClass)} (${exit.pnlPct > 0 ? "+" : ""}${exit.pnlPct.toFixed(2)}%)`);
    }
    changed = true;
  }
  if (changed) {
    saveJournal();
    applyAnalysis();
  }
  return changed;
}

async function refreshLiveQuotes() {
  if (state.refreshingQuotes || !state.symbol) return;
  state.refreshingQuotes = true;
  const requestedSymbol = state.symbol;
  const openSymbols = state.journal.filter(trade => trade.status === "OPEN").map(trade => trade.symbol);
  const symbols = [...new Set([requestedSymbol, ...openSymbols])].slice(0, 25);
  try {
    const data = await getJson(quoteUrl(symbols));
    const receivedAt = Date.now();
    for (const [symbol, quote] of Object.entries(data)) state.quoteBySymbol[symbol] = { ...quote, localReceivedAt: receivedAt };
    if (requestedSymbol === state.symbol && data[state.symbol]) {
      state.quote = state.quoteBySymbol[state.symbol];
      if (state.bars.length && state.higherBars.length) {
        applyAnalysis();
        processAutoPaperSignal();
      }
    }
    if (updateClosedTrades(state.quoteBySymbol)) {
      renderJournal();
      state.learning.signature = "";
      runLearning(true);
    }
    if (!quoteIsFresh(state.quote) && requestedSymbol === state.symbol) setFeedStatus("stale", state.quote?.marketState === "closed" ? "MARKET CLOSED · LAST QUOTE" : "QUOTE STALE");
  } catch (error) {
    if (requestedSymbol === state.symbol) {
      setFeedStatus("error", "LIVE QUOTE REFRESH FAILED");
      if (!quoteIsFresh(state.quote)) {
        state.quote = null;
        applyAnalysis();
      }
      scheduleRecovery(error, loadAnalysis);
    }
  } finally {
    state.refreshingQuotes = false;
  }
}

function bindControls() {
  document.querySelectorAll(".asset-tab").forEach(button => button.addEventListener("click", () => {
    if (button.dataset.asset === state.assetClass) return;
    state.assetClass = button.dataset.asset;
    document.querySelectorAll(".asset-tab").forEach(tab => {
      const active = tab === button;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    el("asset-search").value = "";
    renderCategories();
    renderSymbols(state.assetClass === "Crypto" ? "BTCUSD" : "EURUSD");
  }));
  el("asset-category").addEventListener("change", () => {
    state.category = el("asset-category").value;
    renderSymbols();
  });
  el("asset-search").addEventListener("input", () => renderSymbols());
  el("asset-symbol").addEventListener("change", () => {
    state.symbol = el("asset-symbol").value;
    loadAnalysis();
  });
  el("market-interval").addEventListener("change", loadAnalysis);
  el("market-refresh").addEventListener("click", loadAnalysis);
  for (const id of ["analysis-direction", "risk-atr", "risk-reward"]) {
    el(id).addEventListener("change", () => {
      if (state.bars.length && state.higherBars.length) applyAnalysis();
      runHistoricalReplay();
      renderAutoPaperStatus();
    });
  }
  for (const id of ["indicator-macd", "indicator-rsi", "indicator-higher", "indicator-bollinger"]) {
    el(id).addEventListener("change", () => {
      state.learning.signature = "";
      state.learning.model = null;
      state.learning.result = null;
      try { localStorage.setItem(INDICATOR_KEY, JSON.stringify(readIndicators())); } catch {}
      renderLearning();
      if (state.bars.length && state.higherBars.length) {
        applyAnalysis();
        runLearning(true);
      }
    });
  }
  el("learn-now").addEventListener("click", () => runLearning(true));
  el("auto-paper-toggle").checked = state.autoPaper.enabled;
  el("auto-paper-toggle").addEventListener("change", () => {
    state.autoPaper.enabled = el("auto-paper-toggle").checked;
    state.autoPaper.initialized = Number.isFinite(Number(state.analysis?.lastClosedBar?.time));
    state.autoPaper.lastBarTime = state.autoPaper.initialized ? Number(state.analysis.lastClosedBar.time) : 0;
    state.autoPaper.message = state.autoPaper.enabled ? "ON · SCANNING FOR SIGNALS" : "AUTO PAPER OFF";
    try { localStorage.setItem(AUTO_PAPER_KEY, String(state.autoPaper.enabled)); } catch {}
    renderAutoPaperStatus();
    if (state.autoPaper.enabled) processAutoPaperSignal();
    if (state.analysis) applyAnalysis();
  });
  el("self-heal-toggle").checked = state.selfHealing;
  el("self-heal-toggle").addEventListener("change", () => {
    state.selfHealing = el("self-heal-toggle").checked;
    try { localStorage.setItem(SELF_HEAL_KEY, String(state.selfHealing)); } catch {}
    if (!state.selfHealing && state.recovery.timer) {
      clearTimeout(state.recovery.timer);
      state.recovery.timer = null;
      state.recovery.dueAt = 0;
      state.recovery.retryAction = null;
    } else if (state.selfHealing && state.recovery.lastError) {
      scheduleRecovery(new Error(state.recovery.lastError), state.assets.length ? loadAnalysis : loadAssets);
    }
    renderHealingStatus();
  });
  el("paper-open").addEventListener("click", logPaperTrade);
  el("historical-replay").addEventListener("toggle", event => {
    if (event.currentTarget.open) event.currentTarget.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  el("journal-clear").addEventListener("click", () => {
    if (!state.journal.length || !window.confirm("Clear this browser's paper-trade history? This cannot be undone.")) return;
    state.journal = [];
    saveJournal();
    renderJournal();
  });
}

function initMarketDesk() {
  restoreIndicators();
  bindControls();
  renderLearning();
  renderTimeframeBoard();
  renderJournal();
  renderHistoricalReplay();
  loadAssets();
  window.addEventListener("aurelia:signal-mode-change", event => {
    if (!["trend", "strict"].includes(event.detail?.mode)) return;
    state.signalMode = event.detail.mode;
    if (state.analysis) applyAnalysis();
    runHistoricalReplay();
  });
  window.addEventListener("aurelia:alerts-enabled", () => {
    const side = state.analysis?.signalSide || "none";
    if (["long", "short"].includes(side)) {
      const barTime = Number(state.analysis?.lastClosedBar?.time);
      if (Number.isFinite(barTime)) announceSignal(side, barTime, true);
    }
  });
  window.addEventListener("aurelia:push-state", event => {
    const backgroundEvents = event.detail?.events;
    if (!Array.isArray(backgroundEvents) || !backgroundEvents.length) return;
    const result = reconcileBackgroundPaperTrades(state.journal, backgroundEvents);
    if (!result.changed) return;
    state.journal = result.trades;
    for (const trade of state.journal) {
      const asset = state.assets.find(row => row.name === trade.symbol);
      if (asset) trade.assetClass = asset.type;
    }
    saveJournal();
    renderJournal();
    if (state.analysis) applyAnalysis();
    if (backgroundEvents.some(row => ["TAKE_PROFIT", "STOP_LOSS"].includes(row.type))) {
      state.learning.signature = "";
      runLearning(true);
    }
  });
  window.addEventListener("aurelia:refresh-live", loadAnalysis);
  window.addEventListener("resize", () => {
    if (state.analysis) drawMarketChart(state.analysis, state.quote, state.symbol, state.assetClass,
      liveCandleBars(state.analysis.bars, state.bars, state.quote, el("market-interval").value));
  });
  window.addEventListener("offline", () => setFeedStatus("offline", "OFFLINE · LAST DATA KEPT"));
  window.addEventListener("online", () => state.assets.length ? loadAnalysis() : loadAssets());
  setInterval(refreshLiveQuotes, 10_000);
  setInterval(() => {
    const refreshEvery = { "1m": 20_000, "5m": 30_000, "15m": 60_000, "1h": 180_000, "4h": 300_000 }[el("market-interval").value] || 60_000;
    if (state.assets.length && !el("market-refresh").disabled && Date.now() - state.lastAnalysisAt >= refreshEvery) loadAnalysis();
  }, 5_000);
}

if (typeof document !== "undefined") initMarketDesk();
