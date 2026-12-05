import { advanceTrailingStop, DEFAULT_MODEL, inspectLatestSetup, learnStrategy, modelKey, recoveryDelay, replayPaperSignals, ROUND_TRIP_COST_PCT, validModel } from "./adaptive-learner.mjs?v=trailing-stops-v1";
import { fetchHistoryPage, fetchPublicQuote, findHistorySource, listPublicCryptoMarkets, mergeHistoryBars } from "./market-history.mjs?v=crypto-history-v3";

const API = "https://biquote.io/api";
const G10 = new Set(["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD"]);
const CURRENCIES = new Set([...G10, "CNY", "HKD", "SGD", "NOK", "SEK", "DKK", "MXN", "ZAR", "TRY", "PLN", "HUF", "CZK", "THB", "INR", "ILS", "KRW", "TWD", "BRL", "RUB", "AED", "SAR"]);
const MAJORS = new Set(["EURUSD", "GBPUSD", "USDJPY", "USDCHF", "USDCAD", "AUDUSD", "NZDUSD"]);
const LARGE_CRYPTO = new Set(["BTCUSD", "ETHUSD", "BNBUSD", "XRPUSD", "SOLUSD", "LTCUSD", "DOGEUSD", "ADAUSD", "BCHUSD", "LINKUSD", "DOTUSD", "TRXUSD", "AVAXUSD", "XLMUSD"]);
const FEATURED_CRYPTO = Object.freeze(["BTCUSD", "ETHUSD", "SOLUSD"]);
const STORAGE_KEY = "aurelia.paperTrades.v1";
const SELF_HEAL_KEY = "aurelia.selfHealing.v1";
const INDICATOR_KEY = "aurelia.indicators.v1";
const AUTO_PAPER_KEY = "aurelia.autoPaper.v1";
const SIGNAL_MODE_KEY = "aurelia.signalMode.v1";
const FAVORITE_KEY = "aurelia.favoriteMarkets.v1";
const PAPER_RISK_KEY = "aurelia.paperRisk.v1";
const DEFAULT_FAVORITES = Object.freeze([
  { symbol: "BTCUSD", type: "Crypto" }, { symbol: "ETHUSD", type: "Crypto" },
  { symbol: "EURUSD", type: "Forex" }, { symbol: "GBPUSD", type: "Forex" },
]);
export const MAX_OPEN_AUTO_PAPER = 1;
const SCAN_INTERVALS = Object.freeze(["1m", "5m", "15m", "1h", "4h"]);
const INTERVAL_MS = Object.freeze({ "1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000 });
const HIGHER_INTERVAL = Object.freeze({ "1m": "5m", "5m": "15m", "15m": "1h", "1h": "4h", "4h": "1d" });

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

function readPaperRiskSettings() {
  const defaults = { accountSize: 10_000, riskPercent: 0.5, dailyLossLimitPct: 2 };
  try {
    const saved = JSON.parse(localStorage.getItem(PAPER_RISK_KEY) || "null");
    return {
      accountSize: Math.min(10_000_000, Math.max(100, Number(saved?.accountSize) || defaults.accountSize)),
      riskPercent: Math.min(2, Math.max(0.1, Number(saved?.riskPercent) || defaults.riskPercent)),
      dailyLossLimitPct: Math.min(10, Math.max(0.5, Number(saved?.dailyLossLimitPct) || defaults.dailyLossLimitPct)),
    };
  } catch { return defaults; }
}

function readFavorites() {
  try {
    const saved = JSON.parse(localStorage.getItem(FAVORITE_KEY) || "null");
    if (Array.isArray(saved)) return saved.filter(row => row && typeof row.symbol === "string" && ["Crypto", "Forex"].includes(row.type)).slice(0, 8);
  } catch {}
  return [...DEFAULT_FAVORITES];
}

function restoreIndicators() {
  try {
    const saved = JSON.parse(localStorage.getItem(INDICATOR_KEY) || "null");
    if (!saved || typeof saved !== "object") return;
    for (const [key, id] of [["useMacd", "indicator-macd"], ["useRsi", "indicator-rsi"],
      ["useBollinger", "indicator-bollinger"]]) {
      if (typeof saved[key] === "boolean") el(id).checked = saved[key];
    }
    el("indicator-higher").checked = true;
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
    .filter(row => !search || `${row.name} ${row.description || ""} ${row.marketDataSource || row.quoteSource?.provider || "BiQuote"}`.toLowerCase().includes(search))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function pickerAssets(rows, assetClass, category = "All", query = "", preferred = "") {
  const search = query.trim();
  const matches = filterAssets(rows, assetClass, category, search);
  if (assetClass !== "Crypto" || search) return matches;
  const featured = FEATURED_CRYPTO.map(symbol => matches.find(row => row.name === symbol)).filter(Boolean);
  const selected = matches.find(row => row.name === preferred);
  return selected && !featured.some(row => row.name === selected.name) ? [...featured, selected] : featured;
}

export function mergeMarketAssets(primary, supplementary) {
  const unique = new Map();
  for (const row of [...(primary || []), ...(supplementary || [])]) {
    if (!row || !["Crypto", "Forex"].includes(row.type) || !row.name) continue;
    const key = `${row.type}:${row.name}`;
    if (!unique.has(key)) unique.set(key, row);
  }
  return [...unique.values()];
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

export function candleHistoryCoverage(rows) {
  const bars = closedBars(rows);
  return bars.length ? { count: bars.length, startAt: bars[0].time, endAt: bars.at(-1).time } : null;
}

export function quoteIsFresh(quote) {
  const receivedAt = Number(quote?.localReceivedAt) || Date.now();
  const age = Number(quote?.quoteAgeSeconds) + Math.max(0, Date.now() - receivedAt) / 1000;
  return Boolean(quote && quote.marketState !== "closed" && quote.stale !== true
    && Number.isFinite(age) && age <= 90 && Number(quote.mid || quote.bid || quote.ask) > 0);
}

export function buildPlan(side, quote, atr, stopAtrMultiple = 1.5, rewardRisk = 2) {
  if (!["long", "short"].includes(side) || !quoteIsFresh(quote) || !Number.isFinite(atr) || atr <= 0
    || !Number.isFinite(rewardRisk) || rewardRisk < 2) return null;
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
    || !Number.isFinite(rewardRisk) || rewardRisk < 2) return null;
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

export function canAutoPaperEnter({ enabled, direction, signalSide, barTime, quote, alreadyRecorded = false, openPositions = 0, dailyLossPaused = false, cooldownUntil = 0 }) {
  return enabled === true && direction === "auto" && ["long", "short"].includes(signalSide)
    && Number.isFinite(Number(barTime)) && quoteIsFresh(quote)
    && alreadyRecorded !== true && dailyLossPaused !== true && Number(barTime) >= Number(cooldownUntil || 0)
    && openPositions < MAX_OPEN_AUTO_PAPER;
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
      : signalMode === "trend" ? `No aligned trend watch. ${readout.filterReason ? `${readout.filterReason}; ` : ""}${confirmationStatus} with the ${readout.bias} bias.`
          : signalSide === "none" ? "No fresh EMA crossover trigger. Switch to Trend watch for the current directional bias."
            : `${sideLabel(signalSide)} EMA ${model.fast}/${model.slow} cross confirmed by the selected indicators.`;
  return { bars, higher, quote, atr, signalSide, watchSide, signalMode, plan, reason, model: options.model || null, readout, lastClosedBar: readout.lastClosedBar };
}

function initialRiskFor(trade) {
  const entry = Number(trade?.entry);
  const saved = Number(trade?.initialRisk ?? trade?.risk);
  if (Number.isFinite(saved) && saved > 0) return saved;
  const initialStop = Number(trade?.initialStop ?? trade?.stop);
  return Number.isFinite(entry) && Number.isFinite(initialStop) ? Math.abs(entry - initialStop) : 0;
}

function paperPnl(trade, exit) {
  const side = String(trade?.side || "").toLowerCase(), direction = side === "long" ? 1 : side === "short" ? -1 : 0;
  const entry = Number(trade?.entry), risk = initialRiskFor(trade), price = Number(exit);
  if (!direction || ![entry, risk, price].every(Number.isFinite) || entry <= 0 || risk <= 0 || price <= 0) {
    return { pnlPct: null, pnlR: null };
  }
  const grossPct = 100 * direction * (price - entry) / entry;
  const costR = ROUND_TRIP_COST_PCT / 100 * entry / risk;
  return { pnlPct: grossPct - ROUND_TRIP_COST_PCT, pnlR: direction * (price - entry) / risk - costR };
}

export function managePaperTrade(trade, quote) {
  if (!quoteIsFresh(quote)) return null;
  const side = String(trade?.side || "").toLowerCase();
  const exit = Number(side === "long" ? quote.bid || quote.mid : side === "short" ? quote.ask || quote.mid : NaN);
  const stop = Number(trade?.stop), target = Number(trade?.target);
  if (![exit, stop, target].every(Number.isFinite)) return null;
  const stopHit = side === "long" ? exit <= stop : exit >= stop;
  const targetHit = side === "long" ? exit >= target : exit <= target;
  if (stopHit || targetHit) return {
    updates: null,
    exit: { exit, ...paperPnl(trade, exit), reason: stopHit ? "STOP LOSS" : "TAKE PROFIT", closedAt: quote.timestamp || new Date().toISOString() },
  };
  const updates = advanceTrailingStop({ ...trade, side }, exit, ROUND_TRIP_COST_PCT);
  return updates ? { updates, exit: null } : null;
}

export function paperExit(trade, quote) {
  return managePaperTrade(trade, quote)?.exit || null;
}

export function paperUnrealizedR(trade, quote) {
  if (!trade || !quoteIsFresh(quote)) return null;
  const side = String(trade.side || "").toLowerCase();
  const entry = Number(trade.entry);
  const price = Number(side === "long" ? quote.bid || quote.mid : side === "short" ? quote.ask || quote.mid : NaN);
  const risk = initialRiskFor(trade);
  if (![entry, price, risk].every(Number.isFinite) || entry <= 0 || price <= 0 || risk <= 0) return null;
  return paperPnl(trade, price).pnlR;
}

function tradeResultR(trade) {
  const saved = trade.pnlR === null || trade.pnlR === undefined ? Number.NaN : Number(trade.pnlR);
  if (Number.isFinite(saved)) return saved;
  const risk = initialRiskFor(trade), exit = Number(trade.exit);
  if (!Number.isFinite(risk) || risk <= 0 || !Number.isFinite(exit)) return null;
  return paperPnl(trade, exit).pnlR;
}

export function paperRiskBudget(plan, settings = {}, asset = {}) {
  const accountSize = Number(settings.accountSize), riskPercent = Number(settings.riskPercent);
  const entry = Number(plan?.entry), distance = Math.abs(entry - Number(plan?.stop));
  if (![accountSize, riskPercent, entry, distance].every(Number.isFinite)
    || accountSize <= 0 || riskPercent <= 0 || entry <= 0 || distance <= 0) return null;
  const riskAmount = accountSize * riskPercent / 100;
  const symbol = String(asset.symbol || "").toUpperCase();
  const type = asset.type || "Crypto";
  const sizeUnits = type === "Crypto" || /^[A-Z]{3}USD$/.test(symbol) && !symbol.startsWith("USD")
    ? riskAmount / distance
    : /^USD[A-Z]{3}$/.test(symbol) ? riskAmount * entry / distance : null;
  return { accountSize, riskPercent, riskAmount, stopDistance: distance, sizeUnits };
}

export function dailyPaperLossGuard(trades, dailyLossLimitPct = 2, now = Date.now()) {
  const start = new Date(now);
  if (!Number.isFinite(start.getTime())) return { netPct: 0, lossPct: 0, paused: false };
  start.setUTCHours(0, 0, 0, 0);
  let netPct = 0;
  for (const trade of Array.isArray(trades) ? trades : []) {
    if (trade?.status !== "CLOSED") continue;
    const closedAt = Date.parse(trade.closedAt || "");
    if (!Number.isFinite(closedAt) || closedAt < start.getTime()) continue;
    const resultR = tradeResultR(trade);
    if (!Number.isFinite(resultR)) continue;
    const riskPercent = Number(trade.riskPercentAtEntry);
    netPct += resultR * (Number.isFinite(riskPercent) && riskPercent > 0 ? riskPercent : 0.5);
  }
  const limit = Number(dailyLossLimitPct), lossPct = Math.max(0, -netPct);
  return { netPct, lossPct, paused: Number.isFinite(limit) && limit > 0 && lossPct >= limit, limit };
}

export function paperCooldownUntil(trades, symbol, interval, bars = 3) {
  const duration = INTERVAL_MS[interval];
  if (!duration) return 0;
  const last = (Array.isArray(trades) ? trades : []).filter(trade => trade?.symbol === symbol && trade.status === "CLOSED")
    .map(trade => Date.parse(trade.closedAt || "")).filter(Number.isFinite).sort((a, b) => b - a)[0];
  return Number.isFinite(last) ? last + duration * Math.max(1, Math.floor(Number(bars) || 3)) : 0;
}

export function resolvePrimarySignalState({ analysis, trades = [], quote, symbol, mode = analysis?.signalMode }) {
  const marketTrades = (Array.isArray(trades) ? trades : []).filter(trade => trade?.symbol === symbol);
  const open = marketTrades.filter(trade => trade.status === "OPEN")
    .sort((a, b) => Date.parse(b.openedAt || "") - Date.parse(a.openedAt || ""));
  if (open.length) return { type: "OPEN", trade: open[0], count: open.length, pnlR: paperUnrealizedR(open[0], quote) };

  const side = mode === "strict" ? analysis?.signalSide : analysis?.watchSide;
  if (side === "long" || side === "short") return { type: "WATCHING", side };

  const closed = marketTrades.filter(trade => trade.status === "CLOSED")
    .sort((a, b) => Date.parse(b.closedAt || "") - Date.parse(a.closedAt || ""));
  if (closed.length) return { type: "CLOSED", trade: closed[0], pnlR: tradeResultR(closed[0]) };
  return { type: "WAITING" };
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
  const makeTrade = event => {
    const entry = Number(event.entry), stop = Number(event.stop);
    const initialRisk = Number(event.initialRisk) || Math.abs(entry - stop);
    return {
      id: event.sourceId || `background:${event.symbol}:${event.interval}:${event.signalAt}:${event.side}`,
      symbol: event.symbol, description: event.symbol, assetClass: "Crypto", side: event.side.toUpperCase(),
      entry, stop, target: Number(event.target), interval: event.interval,
      risk: initialRisk, initialStop: Number(event.initialStop) || stop, initialRisk,
      atrAtEntry: Number(event.atrAtEntry) || initialRisk / (Number(event.stopAtrMultiple) || DEFAULT_MODEL.stopAtrMultiple),
      stopAtrMultiple: Number(event.stopAtrMultiple) || DEFAULT_MODEL.stopAtrMultiple,
      bestPrice: Number(event.bestPrice) || entry, stopStage: event.stopStage || "INITIAL",
      signalId: `${event.symbol}:${event.interval}:${event.signalAt}:${event.side}:background`,
      signalType: event.source === "browser" ? "existing paper position" : "background replay",
      automatic: event.source !== "browser", learningKey: "",
      openedAt: new Date(Number(event.openedAt)).toISOString(), status: "OPEN",
      exit: null, closedAt: null, pnlR: null, pnlPct: null, exitReason: null,
    };
  };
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
    const exit = Number(event.exit), entry = Number(trade.entry), risk = initialRiskFor(trade);
    if (![exit, entry, risk].every(Number.isFinite) || risk <= 0) continue;
    const result = paperPnl(trade, exit);
    Object.assign(trade, {
      exit, closedAt: new Date(Number(event.time)).toISOString(), status: "CLOSED",
      pnlPct: event.pnlPct !== null && Number.isFinite(Number(event.pnlPct)) ? Number(event.pnlPct) : result.pnlPct,
      pnlR: event.pnlR !== null && Number.isFinite(Number(event.pnlR)) ? Number(event.pnlR) : result.pnlR,
      exitReason: event.type === "TAKE_PROFIT" ? "TAKE PROFIT" : "STOP LOSS",
    });
    changed = true;
  }
  return { trades: rows, changed };
}

const el = id => document.getElementById(id);
const priceText = (value, symbol, type) => {
  if (!Number.isFinite(Number(value))) return "—";
  const jpy = type === "Forex" && symbol.includes("JPY");
  const digits = type === "Forex" ? (jpy ? 3 : 5) : Number(value) < 1 ? 6 : Number(value) < 1000 ? 4 : 2;
  return Number(value).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
};
const localTime = value => value ? new Date(value).toLocaleString() : "—";

const state = {
  assets: [], assetClass: "Crypto", category: "All", symbol: "BTCUSD",
  favorites: readFavorites(),
  paperRisk: readPaperRiskSettings(),
  bars: [], higherBars: [], quote: null, quoteBySymbol: {}, analysis: null, journal: loadJournal(),
  requestId: 0, refreshingQuotes: false, lastAnalysisAt: 0, lastGoodAt: 0, selfHealing: readSelfHealingSetting(),
  candleCache: Object.create(null),
  timeframeScan: { requestId: 0, key: "", updatedAt: 0, busy: false, rows: [] },
  autoPaper: { enabled: readAutoPaperSetting(), initialized: false, lastBarTime: 0, message: "" },
  historicalReplay: { signature: "", result: null },
  signalMode: readSignalMode(),
  recovery: { timer: null, dueAt: 0, attempts: 0, lastError: "", retryAction: null },
  publicMarketError: "",
  learning: { marketKey: "", signature: "", model: null, result: null, busy: false },
  chartHistory: { key: "", checked: false, loading: false, source: null, rows: [], hasMore: false, error: "" },
};

function linePath(values, width, height, padding = 5) {
  const numbers = values.map(Number).filter(Number.isFinite);
  if (numbers.length < 2) return { d: "", last: null };
  const low = Math.min(...numbers), span = Math.max(Number.EPSILON, Math.max(...numbers) - low);
  const points = numbers.map((value, index) => ({
    x: padding + index * (width - padding * 2) / (numbers.length - 1),
    y: height - padding - (value - low) * (height - padding * 2) / span,
  }));
  return { d: points.map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" "), last: points.at(-1) };
}

function renderHomeSummary() {
  const price = el("home-price");
  if (!price) return;
  const interval = el("market-interval").value;
  const quote = state.quote, analysis = state.analysis;
  const age = Number(quote?.quoteAgeSeconds);
  el("home-market-label").textContent = `${state.symbol || "Market"} · ${interval}`;
  price.textContent = quoteIsFresh(quote) ? priceText(quote.mid || (Number(quote.bid) + Number(quote.ask)) / 2, state.symbol, state.assetClass) : "—";
  el("home-age").textContent = quoteIsFresh(quote) ? `${Math.max(0, Math.round(age))}s ago` : quote?.marketState === "closed" ? "Market closed · last quote" : "Quote stale or unavailable";
  const mode = state.signalMode === "trend" ? "Trend watch" : "Strict";
  const side = state.signalMode === "trend" ? analysis?.watchSide : analysis?.signalSide;
  const posture = ["long", "short"].includes(side) ? `${side.toUpperCase()} ${state.signalMode === "trend" ? "WATCH" : "SIGNAL"}` : "WAIT";
  el("home-posture").textContent = posture;
  el("home-posture").dataset.side = ["long", "short"].includes(side) ? side : "none";
  el("home-mode-hint").textContent = `${mode} · closed candles`;
  el("home-signal-lean").textContent = posture;
  const confluence = analysis?.readout?.confluence;
  el("home-confirmations").textContent = confluence ? confluence.selected ? `${confluence.aligned}/${confluence.selected}` : "EMA only" : "—";
  el("home-open-count").textContent = `${state.journal.filter(trade => trade.status === "OPEN").length} open`;
  const netR = state.journal.filter(trade => trade.status === "CLOSED").map(tradeResultR).filter(Number.isFinite)
    .reduce((sum, value) => sum + value, 0);
  el("home-net-r").textContent = `${netR > 0 ? "+" : ""}${netR.toFixed(2)}R`;
  el("home-net-r").dataset.side = netR > 0 ? "long" : netR < 0 ? "short" : "none";
  const currentSignal = ["long", "short"].includes(side)
    ? `${posture} · ${state.symbol}`
    : `No active signal · ${analysis?.reason || "waiting for closed-candle analysis"}`;
  el("home-latest").textContent = currentSignal;
  const lastBar = analysis?.readout?.lastClosedBar;
  el("home-latest-meta").textContent = `${interval} · last closed candle ${lastBar ? localTime(lastBar.time) : "not available"}`;
  const spark = linePath((analysis?.bars || []).slice(-40).map(row => row.close), 320, 72, 5);
  el("home-sparkline-path").setAttribute("d", spark.d);
  if (spark.last) {
    el("home-sparkline-dot").setAttribute("cx", spark.last.x.toFixed(1));
    el("home-sparkline-dot").setAttribute("cy", spark.last.y.toFixed(1));
  }
  el("home-sparkline-dot").style.fill = side === "long" ? "var(--mint)" : side === "short" ? "var(--rose)" : "var(--amber)";
  const watchlist = el("home-watchlist");
  if (!watchlist) return;
  watchlist.replaceChildren();
  const favorites = state.favorites.filter(row => row.type === "Crypto").slice(0, 3);
  if (!favorites.length) {
    const empty = document.createElement("div");
    empty.className = "scan-note";
    empty.textContent = "No saved crypto favorites. Add one in the market picker.";
    watchlist.append(empty);
  }
  for (const favorite of favorites) {
    const asset = state.assets.find(row => row.name === favorite.symbol && row.type === "Crypto");
    const quoteRow = state.quoteBySymbol[favorite.symbol];
    const button = document.createElement("button");
    button.className = "watch-row";
    button.type = "button";
    button.dataset.openSymbol = favorite.symbol;
    button.dataset.openType = "Crypto";
    const name = document.createElement("span");
    name.textContent = asset?.description ? `${favorite.symbol} · ${asset.description}` : favorite.symbol;
    const value = document.createElement("span");
    value.textContent = quoteIsFresh(quoteRow) ? priceText(quoteRow.mid || (Number(quoteRow.bid) + Number(quoteRow.ask)) / 2, favorite.symbol, "Crypto")
      : quoteRow?.marketState === "closed" ? "Market closed" : quoteRow ? "Stale" : "Loading quote";
    button.append(name, value);
    watchlist.append(button);
  }
  renderTimeframeChips();
}

function renderTimeframeChips() {
  const container = el("home-timeframe-chips");
  if (!container) return;
  container.replaceChildren();
  const rows = state.timeframeScan.rows;
  if (!rows.length) {
    const empty = document.createElement("span");
    empty.className = "timeframe-chip";
    empty.textContent = state.timeframeScan.busy ? "Scanning closed candles" : "No scan data yet";
    container.append(empty);
    return;
  }
  for (const row of rows) {
    const chip = document.createElement("span");
    chip.className = "timeframe-chip";
    const quoteReady = quoteIsFresh(state.quote);
    const side = quoteReady ? row.side : "none";
    chip.dataset.side = side || "none";
    chip.textContent = `${row.interval} ${quoteReady ? row.label : state.quote?.marketState === "closed" ? "CLOSED" : "STALE"}`;
    container.append(chip);
  }
}

function renderTimeframeScan() {
  const list = el("timeframe-scan");
  if (!list) return;
  const status = el("timeframe-scan-status");
  status.textContent = state.timeframeScan.busy ? "SCANNING" : !quoteIsFresh(state.quote)
    ? state.quote?.marketState === "closed" ? "MARKET CLOSED" : "QUOTE STALE"
    : state.timeframeScan.rows.length ? `${state.timeframeScan.rows.length}/5 CHECKED` : "NO DATA";
  el("analyzer-symbol").textContent = state.symbol || "—";
  list.replaceChildren();
  if (!state.timeframeScan.rows.length) {
    const message = document.createElement("div");
    message.className = "scan-note";
    message.textContent = state.timeframeScan.busy ? "Loading candles and applying the existing rules…" : "No timeframe scan data is available yet.";
    list.append(message);
  }
  for (const row of state.timeframeScan.rows) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "scan-row";
    button.dataset.scanInterval = row.interval;
    const quoteReady = quoteIsFresh(state.quote);
    const displaySide = quoteReady ? row.side : "none";
    button.dataset.side = displaySide || "none";
    if (el("market-interval").value === row.interval) button.setAttribute("aria-current", "true");
    const interval = document.createElement("span");
    interval.className = "scan-interval";
    interval.textContent = row.interval;
    const detail = document.createElement("span");
    detail.className = "scan-detail";
    const efficiency = row.efficiency === null ? "efficiency unavailable" : `path efficiency ${Math.round(row.efficiency * 100)}%`;
    const checks = row.selected ? `${row.aligned}/${row.selected} selected checks` : "no extra checks selected";
    const summary = document.createElement("span");
    summary.textContent = row.status === "error" ? row.message : `${efficiency} · ${checks}`;
    const bar = document.createElement("span");
    bar.className = "scan-bar";
    const filled = row.efficiency === null ? 0 : Math.max(0, Math.min(10, Math.round(row.efficiency * 10)));
    for (let index = 0; index < 10; index++) {
      const cell = document.createElement("i");
      if (index < filled) cell.className = "on";
      bar.append(cell);
    }
    detail.append(summary, bar);
    const label = document.createElement("span");
    label.className = "scan-state";
    label.textContent = quoteReady ? row.label : state.quote?.marketState === "closed" ? "CLOSED" : "STALE";
    button.append(interval, detail, label);
    list.append(button);
  }
  renderTimeframeChips();
}

function renderSignalFeed() {
  const feed = el("signal-feed");
  if (!feed) return;
  feed.replaceChildren();
  const trades = [...state.journal].sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt)).slice(0, 3);
  if (!trades.length) {
    const empty = document.createElement("div");
    empty.className = "scan-note";
    empty.textContent = "No saved paper entries yet.";
    feed.append(empty);
    return;
  }
  for (const trade of trades) {
    const row = document.createElement("article");
    row.className = "signal-row";
    const title = document.createElement("strong");
    title.textContent = `${trade.side} ${trade.symbol} · ${trade.status}`;
    const detail = document.createElement("small");
    const result = trade.status === "OPEN" ? "open position" : `${trade.exitReason || "closed"} · ${Number.isFinite(tradeResultR(trade)) ? `${tradeResultR(trade) > 0 ? "+" : ""}${tradeResultR(trade).toFixed(2)}R` : "result unavailable"}`;
    detail.textContent = `${trade.automatic ? "Auto paper" : "Manual paper"} · ${localTime(trade.openedAt)} · entry ${priceText(trade.entry, trade.symbol, trade.assetClass)} · ${result}`;
    row.append(title, detail);
    feed.append(row);
  }
}

function renderJournalEquity() {
  const path = el("journal-equity-path");
  if (!path) return;
  let cumulative = 0;
  const values = state.journal.filter(trade => trade.status === "CLOSED")
    .map(trade => ({ trade, result: tradeResultR(trade) }))
    .filter(row => Number.isFinite(row.result))
    .sort((a, b) => Date.parse(a.trade.closedAt || "") - Date.parse(b.trade.closedAt || ""))
    .map(row => (cumulative += row.result));
  const chart = linePath(values, 320, 82, 5);
  path.setAttribute("d", chart.d);
  el("journal-equity-note").textContent = values.length ? `${values.length} closed paper results · cumulative R` : "No closed paper results with R values yet.";
}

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
  el("asset-category-field").hidden = state.assetClass === "Crypto";
  el("asset-search").placeholder = state.assetClass === "Crypto"
    ? "BTC, ETH, SOL, or any active crypto" : "Search an active forex pair";
  el("asset-search-hint").textContent = state.assetClass === "Crypto"
    ? state.publicMarketError
      ? "Public exchange lists are unavailable; showing BiQuote markets only."
      : "Search active BiQuote, Binance.US, and Kraken crypto markets; venue and data source are shown."
    : "Search matches active forex pairs; choose a result to load it.";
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

function renderSymbols(preferred = state.symbol, { load = true } = {}) {
  const select = el("asset-symbol"), query = el("asset-search").value;
  const rows = pickerAssets(state.assets, state.assetClass, state.category, query, preferred);
  select.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement("option");
    empty.value = ""; empty.textContent = query.trim() ? "No active instruments match this search" : "No active instruments in this group";
    select.append(empty);
    if (load && !query.trim()) state.symbol = "";
  } else {
    const searched = query.trim().length > 0;
    if (searched && !rows.some(row => row.name === state.symbol)) {
      const prompt = document.createElement("option");
      prompt.value = "";
      prompt.textContent = "Choose a search result";
      prompt.disabled = true;
      select.append(prompt);
    }
    for (const row of rows) {
      const option = document.createElement("option");
      option.value = row.name;
      const description = row.description || row.name;
      const source = row.marketDataSource || row.quoteSource?.provider || "BiQuote";
      option.textContent = `${row.name} · ${description}${description.includes(source) ? "" : ` · ${source}`}`;
      select.append(option);
    }
    const selection = searched
      ? rows.some(row => row.name === state.symbol) ? state.symbol : ""
      : rows.some(row => row.name === preferred) ? preferred
        : rows.find(row => row.name === (state.assetClass === "Crypto" ? "BTCUSD" : "EURUSD"))?.name || rows[0].name;
    select.value = selection;
    if (load && !searched) state.symbol = selection;
  }
  const available = state.assets.filter(row => row.type === state.assetClass).length;
  const featuredCount = rows.filter(row => FEATURED_CRYPTO.includes(row.name)).length;
  const selectedExtra = rows.some(row => row.name === state.symbol && !FEATURED_CRYPTO.includes(row.name));
  el("market-universe").textContent = state.assetClass === "Crypto" && !query.trim()
    ? `${featuredCount} featured${selectedExtra ? " · selected market also shown" : ""} · ${available} listed crypto markets · search`
    : `${rows.length} matches · ${available} listed ${state.assetClass.toLowerCase()} instruments`;
  renderFavorites();
  if (!load) return;
  if (state.symbol) loadAnalysis();
  else {
    state.requestId++;
    clearAnalysis("No active instruments match this search and subcategory.");
    setFeedStatus("stale", "NO INSTRUMENT SELECTED");
  }
}

function renderFavorites() {
  const list = el("market-favorites"), current = selectedAsset();
  list.replaceChildren();
  for (const favorite of state.favorites) {
    const asset = state.assets.find(row => row.name === favorite.symbol && row.type === favorite.type);
    if (!asset) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = asset.name;
    button.setAttribute("aria-pressed", String(asset.name === state.symbol && asset.type === state.assetClass));
    button.addEventListener("click", () => {
      state.assetClass = asset.type;
      document.querySelectorAll(".asset-tab").forEach(tab => {
        const active = tab.dataset.asset === state.assetClass;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-selected", String(active));
      });
      el("asset-search").value = "";
      renderCategories();
      renderSymbols(asset.name);
    });
    list.append(button);
  }
  const toggle = el("market-favorite-toggle");
  if (!toggle) return;
  const saved = current && state.favorites.some(row => row.symbol === current.name && row.type === current.type);
  el("trade-favorite-mark").textContent = saved ? "★" : "☆";
  toggle.disabled = !current;
  toggle.setAttribute("aria-pressed", String(Boolean(saved)));
  toggle.textContent = saved ? "★ Saved favorite" : "☆ Add current";
}

function toggleCurrentFavorite() {
  const asset = selectedAsset();
  if (!asset) return;
  const index = state.favorites.findIndex(row => row.symbol === asset.name && row.type === asset.type);
  if (index >= 0) state.favorites.splice(index, 1);
  else state.favorites = [...state.favorites, { symbol: asset.name, type: asset.type }].slice(-8);
  try { localStorage.setItem(FAVORITE_KEY, JSON.stringify(state.favorites)); } catch {}
  renderFavorites();
}

function readIndicators() {
  return {
    useMacd: el("indicator-macd").checked,
    useRsi: el("indicator-rsi").checked,
    useHigherTimeframe: true,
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
    rewardRisk: Math.max(2, model?.rewardRisk ?? Math.min(5, Math.max(2, Number.isFinite(rewardRisk) ? rewardRisk : 2))),
    interval: el("market-interval").value,
    indicators: readIndicators(),
    model,
  };
}

function currentChartHistory() {
  const key = `${state.symbol}:${el("market-interval").value}`;
  return state.chartHistory.key === key ? state.chartHistory : null;
}

function drawCurrentChart(fitContent = false) {
  const history = currentChartHistory();
  const externalRows = history?.rows.length ? history.rows : null;
  const rows = externalRows || liveCandleBars(state.analysis?.bars || [], state.bars, state.quote, el("market-interval").value);
  const provider = externalRows ? history.source?.provider : selectedAsset()?.quoteSource?.provider || "BiQuote";
  drawMarketChart(state.analysis, state.quote, state.symbol, state.assetClass, rows,
    provider, fitContent);
}

function applyAnalysis() {
  state.analysis = analyzeMarket(state.bars, state.higherBars, state.quote, getOptions());
  renderQuoteAndPlan();
  drawCurrentChart();
  if (state.analysis.readout) {
    const options = getOptions();
    const model = validModel(options.model) ? options.model : {
      ...DEFAULT_MODEL, ...options.indicators,
      stopAtrMultiple: options.stopAtrMultiple, rewardRisk: options.rewardRisk,
    };
    window.dispatchEvent(new CustomEvent("aurelia:push-config", { detail: {
      symbol: state.symbol,
      marketDataSource: selectedAsset()?.marketDataSource || "BiQuote",
      interval: options.interval,
      mode: state.signalMode,
       model,
       autoPaperEnabled: state.autoPaper.enabled,
       direction: options.direction,
       cooldownUntil: paperCooldownUntil(state.journal, state.symbol, options.interval),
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
           risk: initialRiskFor(trade),
           initialStop: trade.initialStop,
           initialRisk: trade.initialRisk,
           atrAtEntry: trade.atrAtEntry,
           stopAtrMultiple: trade.stopAtrMultiple,
           bestPrice: trade.bestPrice,
           stopStage: trade.stopStage,
        };
      }),
      currentSide: state.analysis.signalSide,
      lastBarTime: Number(state.analysis.lastClosedBar?.time) || null,
    } }));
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
  const open = state.journal.filter(trade => trade.status === "OPEN" && trade.symbol === state.symbol).length;
  const daily = dailyPaperLossGuard(state.journal, state.paperRisk.dailyLossLimitPct);
  const message = !state.autoPaper.enabled ? "AUTO PAPER OFF"
    : el("analysis-direction").value !== "auto" ? "PAUSED · FOLLOW SIGNAL"
      : daily.paused ? "PAUSED · DAILY LOSS LIMIT"
        : open >= MAX_OPEN_AUTO_PAPER ? "ON · POSITION OPEN · WAITING"
        : `ON · ${open} OPEN · SCANNING FOR SIGNALS`;
  node.dataset.state = !state.autoPaper.enabled ? "off" : daily.paused || open >= MAX_OPEN_AUTO_PAPER ? "held" : "on";
  node.textContent = message;
  renderPaperRiskStatus();
}

function renderTradeExecution(resolved = resolvePrimarySignalState({
  analysis: state.analysis, trades: state.journal,
  quote: state.quote || state.quoteBySymbol[state.symbol], symbol: state.symbol, mode: state.signalMode,
})) {
  const active = state.journal.filter(trade => trade.status === "OPEN" && trade.symbol === state.symbol)
    .sort((a, b) => Date.parse(b.openedAt || "") - Date.parse(a.openedAt || ""))[0];
  const pill = el("trade-signal-pill");
  const side = resolved.side || resolved.trade?.side?.toLowerCase() || "none";
  const result = Number.isFinite(resolved.pnlR) ? ` · ${resolved.pnlR > 0 ? "+" : ""}${resolved.pnlR.toFixed(2)}R` : "";
  const labels = {
    OPEN: `${active?.side === "LONG" ? "Long" : "Short"} position`,
    WATCHING: `${side === "long" ? "Long" : "Short"} watch`,
    CLOSED: `Last trade${result}`,
    WAITING: "Waiting",
  };
  pill.textContent = `${labels[resolved.type] || "Waiting"} ▾`;
  pill.dataset.side = side;
  pill.title = el("plan-explanation").textContent;

  const flatActions = el("trade-flat-actions"), openPosition = el("trade-open-position");
  flatActions.hidden = Boolean(active);
  openPosition.hidden = !active;
  if (active) {
    el("trade-open-entry").textContent = priceText(active.entry, active.symbol, active.assetClass);
    el("trade-open-stop").textContent = priceText(active.stop, active.symbol, active.assetClass);
    el("trade-open-target").textContent = priceText(active.target, active.symbol, active.assetClass);
    el("trade-open-pnl").textContent = Number.isFinite(resolved.pnlR)
      ? `${resolved.pnlR > 0 ? "+" : ""}${resolved.pnlR.toFixed(2)}R` : "—";
  }
  const dailyPaused = dailyPaperLossGuard(state.journal, state.paperRisk.dailyLossLimitPct).paused;
  const cooling = Date.now() < paperCooldownUntil(state.journal, state.symbol, el("market-interval").value);
  const canEnter = Boolean(selectedAsset() && state.analysis?.readout && Number(state.analysis?.atr) > 0
    && quoteIsFresh(state.quote) && !active && !dailyPaused && !cooling);
  el("trade-buy-button").disabled = !canEnter;
  el("trade-sell-button").disabled = !canEnter;
  el("close-current-position").disabled = !active || !quoteIsFresh(state.quote);
}

function renderPaperRiskStatus() {
  const settings = state.paperRisk;
  const budget = settings.accountSize * settings.riskPercent / 100;
  const plan = state.analysis?.plan;
  const asset = selectedAsset();
  const sizing = plan && asset ? paperRiskBudget(plan, settings, { symbol: asset.name, type: asset.type }) : null;
  const formatMoney = value => `$${Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  el("paper-risk-summary").textContent = sizing && sizing.sizeUnits !== null
    ? `Paper risk budget ${formatMoney(budget)} (${settings.riskPercent}% of ${formatMoney(settings.accountSize)}); estimated size ${sizing.sizeUnits.toPrecision(4)} base units at the current stop distance.`
    : sizing ? `Paper risk budget ${formatMoney(budget)} (${settings.riskPercent}% of ${formatMoney(settings.accountSize)}). Size is not estimated for this cross-currency pair because conversion data is not loaded.`
      : `Paper risk budget ${formatMoney(budget)} (${settings.riskPercent}% of ${formatMoney(settings.accountSize)}); calculated from the saved stop level.`;
  const daily = dailyPaperLossGuard(state.journal, settings.dailyLossLimitPct);
  const status = el("daily-loss-status");
  status.dataset.state = daily.paused ? "paused" : "ready";
  status.textContent = daily.paused
    ? `Daily paper loss is ${daily.lossPct.toFixed(2)}% of risked balance; new entries paused until 00:00 UTC. Limit ${settings.dailyLossLimitPct.toFixed(1)}%.`
    : `Daily paper result ${daily.netPct > 0 ? "+" : ""}${daily.netPct.toFixed(2)}% of risked balance · pause at ${settings.dailyLossLimitPct.toFixed(1)}% loss (UTC day).`;
}

function renderHistoryStatus() {
  const history = currentChartHistory();
  const button = el("load-older-history");
  const rows = history?.rows || [];
  const coverage = candleHistoryCoverage(rows.length ? rows : state.bars);
  button.hidden = !history?.source || !rows.length || (!history.hasMore && !history.loading);
  button.disabled = Boolean(history?.loading);
  button.textContent = history?.loading ? "Loading older…" : "Load older candles";
  if (history?.source && rows.length) {
    const range = coverage ? `${new Date(coverage.startAt).toLocaleDateString()} to ${new Date(coverage.endAt).toLocaleDateString()}` : "date range unavailable";
    const sameSource = selectedAsset()?.quoteSource?.provider === history.source.provider;
    const dataLabel = sameSource ? "quote and analysis use this exchange" : "BiQuote quote and analysis remain separate";
    el("market-history-range").textContent = `${history.source.provider} · ${rows.length} candles · ${range} · ${dataLabel}${history.error ? ` · older request failed: ${history.error}` : history.loading ? " · loading older data" : history.hasMore ? " · load older to continue" : " · oldest exchange data returned; not coin launch"}`;
  } else if (history?.loading) {
    el("market-history-range").textContent = selectedAsset()?.quoteSource
      ? `Loading ${selectedAsset().marketDataSource} candles, quotes, and analysis.`
      : "Checking free crypto history source; live candles and signals remain BiQuote.";
  } else if (history?.error) {
    el("market-history-range").textContent = selectedAsset()?.quoteSource
      ? `Public market data unavailable right now. ${history.error}`
      : `Free crypto history unavailable right now; showing BiQuote candles. ${history.error}`;
  } else if (history?.source && history.checked) {
    el("market-history-range").textContent = `${history.source.provider} has no chart candles for ${state.symbol}; showing the market feed's rolling window.`;
  } else if (history?.checked && state.assetClass === "Crypto") {
    el("market-history-range").textContent = `BiQuote rolling window · no exact public exchange pair found for ${state.symbol}; not inception history.`;
  } else if (coverage) {
    el("market-history-range").textContent = `BiQuote rolling window · ${coverage.count} candles · ${new Date(coverage.startAt).toLocaleDateString()} to ${new Date(coverage.endAt).toLocaleDateString()} · not verified inception history`;
  } else {
    el("market-history-range").textContent = "No closed candles returned by the feed";
  }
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
  renderHistoryStatus();
  el("market-price").textContent = quoteIsFresh(quote) ? priceText(quote.mid || (Number(quote.bid) + Number(quote.ask)) / 2, asset.name, asset.type) : "—";
  const age = Number(quote?.quoteAgeSeconds);
  const quoteAt = quote?.timestamp || quote?.lastQuoteAt;
  el("market-price-meta").textContent = quoteIsFresh(quote) ? `${Math.max(0, Math.round(age))}s ago · ${localTime(quoteAt)}` : "No current quote";
  if (quote?.marketState === "closed") setFeedStatus("stale", "MARKET CLOSED · LAST QUOTE");
  else if (quoteIsFresh(quote)) setFeedStatus("live", `LIVE · ${Math.max(0, Math.round(age))}s OLD`);
  else setFeedStatus("stale", "QUOTE STALE");
  const provider = asset.marketDataSource || "BiQuote";
  const quoteSource = quote?.source && quote.source !== provider ? ` · ${quote.source}` : "";
  el("market-source").textContent = `${provider} live data${quoteSource} · ${quoteAt ? localTime(quoteAt) : "timestamp unavailable"}`;
  const options = getOptions();
  const rule = analysis?.model || { ...DEFAULT_MODEL, ...options.indicators };
  el("market-method").textContent = `${options.interval} closed candles · EMA ${rule.fast}/${rule.slow} · ${options.stopAtrMultiple} ATR stop · ${options.rewardRisk}R target`;
  renderHomeSummary();
  renderTimeframeScan();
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
    renderPrimarySignalState(analysis, quote);
    renderHomeSummary();
    return;
  }
  const plan = analysis.plan, signal = analysis.signalSide;
  const selectedSide = options.direction === "auto" ? options.signalMode === "trend" ? analysis.watchSide : signal : options.direction;
  const isWatch = options.direction === "auto" && options.signalMode === "trend" && selectedSide !== "none";
  const isEntrySignal = options.direction === "auto" && options.signalMode === "strict" && signal !== "none";
  const hasSide = ["long", "short"].includes(selectedSide);
  el("plan-title").textContent = hasSide
    ? `${selectedSide === "long" ? "Long" : "Short"} ${isWatch ? "trend watch" : isEntrySignal ? "entry signal" : "scenario"}`
    : options.signalMode === "trend" ? "WAIT · mixed confirmations" : "WAIT · no fresh EMA cross";
  el("plan-bias").dataset.side = hasSide ? isWatch ? "scenario" : selectedSide : "none";
  el("plan-bias").textContent = hasSide ? isWatch ? `WATCH ${selectedSide.toUpperCase()}` : isEntrySignal ? `${selectedSide.toUpperCase()} SIGNAL` : `${selectedSide.toUpperCase()} SCENARIO` : "WAIT";
  const last = analysis.readout.lastClosedBar;
  const priceTrigger = selectedSide === "long"
    ? `a candle close above ${priceText(last.high, state.symbol, state.assetClass)}`
    : selectedSide === "short" ? `a candle close below ${priceText(last.low, state.symbol, state.assetClass)}` : "a new aligned signal";
  const explanation = isWatch
    ? `${analysis.reason} Next check: ${priceTrigger}. This is a watch, not an order or a promise.`
    : !isEntrySignal && plan && options.direction !== "auto"
      ? `Hypothetical ${plan.side} scenario at the live ${plan.side === "long" ? "ask" : "bid"}; it is not an entry signal.`
      : analysis.reason;
  el("plan-explanation").textContent = explanation;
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
  el("paper-open").disabled = !plan || !quoteIsFresh(quote) || active;
  el("paper-open").textContent = active ? "Paper trade already open" : isWatch ? "Log paper watch" : "Log paper scenario";
  renderAutoPaperStatus();
  renderPrimarySignalState(analysis, quote);
  renderHomeSummary();
}

function renderPrimarySignalState(analysis, quote) {
  const resolved = resolvePrimarySignalState({
    analysis, trades: state.journal, quote: quote || state.quoteBySymbol[state.symbol],
    symbol: state.symbol, mode: state.signalMode,
  });
  const type = resolved.type;
  const bias = el("plan-bias");
  const labels = ["plan-entry-label", "plan-stop-label", "plan-target-label", "plan-rr-label"];
  const values = ["plan-entry", "plan-stop", "plan-target", "plan-rr"];
  bias.dataset.state = type.toLowerCase();
  bias.dataset.side = resolved.side || resolved.trade?.side?.toLowerCase() || "none";
  bias.textContent = type === "OPEN" ? "OPEN TRADE" : type === "WATCHING" ? "WATCHING" : type;
  renderTradeExecution(resolved);

  if (type === "OPEN") {
    const trade = resolved.trade;
    const pnl = Number.isFinite(resolved.pnlR) ? `${resolved.pnlR > 0 ? "+" : ""}${resolved.pnlR.toFixed(2)}R` : "Unavailable · quote stale";
    el("plan-title").textContent = `${trade.symbol} · ${trade.side.toLowerCase()} paper position`;
    el("plan-explanation").textContent = `${resolved.count > 1 ? `${resolved.count} paper positions are open for this market; showing the most recent. ` : ""}${trade.stopStage || "INITIAL"} stop · live P&L ${pnl}. Paper only; no order was placed.`;
    ["Entry", "Stop", "Target", "Live P&L"].forEach((text, index) => { el(labels[index]).textContent = text; });
    [trade.entry, trade.stop, trade.target, resolved.pnlR].forEach((value, index) => {
      el(values[index]).textContent = index === 3
        ? Number.isFinite(value) ? `${value > 0 ? "+" : ""}${value.toFixed(2)}R` : "—"
        : priceText(value, trade.symbol, trade.assetClass);
    });
    return;
  }

  if (type === "WATCHING") {
    const last = analysis?.readout?.lastClosedBar;
    const trigger = resolved.side === "long" ? `Wait for a closed candle above ${priceText(last?.high, state.symbol, state.assetClass)}.`
      : `Wait for a closed candle below ${priceText(last?.low, state.symbol, state.assetClass)}.`;
    const context = analysis?.signalMode === "strict" ? "A fresh EMA crossover is confirmed on a closed candle."
      : `${analysis?.readout?.confluence?.aligned ?? 0}/${analysis?.readout?.confluence?.selected ?? 0} selected confirmations align; higher-timeframe direction agrees.`;
    const plan = analysis?.plan?.side === resolved.side ? analysis.plan : null;
    el("plan-title").textContent = `${resolved.side === "long" ? "Long" : "Short"} market watch`;
    el("plan-explanation").textContent = `${context} ${trigger} This is a watch, not an order or a forecast.`;
    ["Reference price", "Stop level", "Target level", "Reward / risk"].forEach((text, index) => { el(labels[index]).textContent = text; });
    [plan?.entry, plan?.stop, plan?.target, plan ? `1 : ${plan.rewardRisk.toFixed(2)}R` : null].forEach((value, index) => {
      el(values[index]).textContent = index === 3 ? value || "—" : priceText(value, state.symbol, state.assetClass);
    });
    return;
  }

  if (type === "CLOSED") {
    const trade = resolved.trade, result = resolved.pnlR;
    const resultText = Number.isFinite(result) ? `${result > 0 ? "+" : ""}${result.toFixed(2)}R` : "Result unavailable";
    el("plan-title").textContent = `${trade.symbol} · last paper trade closed`;
    el("plan-explanation").textContent = `Closed ${localTime(trade.closedAt)} · ${resultText}. No current aligned watch is active.`;
    ["Entry", "Exit", "Stop", "Result"].forEach((text, index) => { el(labels[index]).textContent = text; });
    [trade.entry, trade.exit, trade.stop, result].forEach((value, index) => {
      el(values[index]).textContent = index === 3
        ? Number.isFinite(value) ? `${value > 0 ? "+" : ""}${value.toFixed(2)}R` : "—"
        : priceText(value, trade.symbol, trade.assetClass);
    });
    return;
  }

  el("plan-title").textContent = "Waiting for a closed-candle setup";
  el("plan-explanation").textContent = analysis?.reason || "No aligned market watch or saved paper result is available.";
  ["Reference price", "Stop level", "Target level", "Risk / reward"].forEach((text, index) => { el(labels[index]).textContent = text; });
  for (const id of values) el(id).textContent = "—";
}

let marketChart = null, candleSeries = null, markerPlugin = null, chartResizeObserver = null;
let chartMarketKey = "", chartPriceLines = [], chartFittedVisible = false;

function createMarketChart() {
  if (marketChart) return marketChart;
  const library = window.LightweightCharts, container = el("market-chart");
  if (!library || !container) throw new Error("The interactive chart library is unavailable.");
  marketChart = library.createChart(container, {
    width: Math.max(1, container.clientWidth), height: Math.max(280, container.clientHeight),
    layout: { background: { type: library.ColorType.Solid, color: "#0a1115" }, textColor: "#849399", fontFamily: "ui-monospace, monospace" },
    grid: { vertLines: { color: "#162426" }, horzLines: { color: "#162426" } },
    crosshair: { mode: library.CrosshairMode.Normal },
    rightPriceScale: { borderColor: "#243b38", scaleMargins: { top: 0.12, bottom: 0.12 } },
    timeScale: { borderColor: "#243b38", rightOffset: 5, timeVisible: true, secondsVisible: false },
    handleScroll: true, handleScale: true,
  });
  candleSeries = marketChart.addSeries(library.CandlestickSeries, {
    upColor: "#72f6ce", downColor: "#bec09b", borderUpColor: "#72f6ce", borderDownColor: "#bec09b",
    wickUpColor: "#72f6ce", wickDownColor: "#bec09b",
  });
  if (typeof library.createSeriesMarkers === "function") markerPlugin = library.createSeriesMarkers(candleSeries, []);
  chartResizeObserver = new ResizeObserver(() => {
    if (!marketChart) return;
    marketChart.resize(Math.max(1, container.clientWidth), Math.max(280, container.clientHeight));
    if (!chartFittedVisible && container.clientWidth > 1 && chartMarketKey) {
      marketChart.timeScale().fitContent();
      chartFittedVisible = true;
    }
  });
  chartResizeObserver.observe(container);
  return marketChart;
}

function clearMarketChart() {
  chartResizeObserver?.disconnect();
  marketChart?.remove();
  marketChart = candleSeries = markerPlugin = chartResizeObserver = null;
  chartPriceLines = [];
  chartMarketKey = "";
  chartFittedVisible = false;
  el("market-chart").replaceChildren();
  el("market-chart-empty").hidden = false;
}

function drawMarketChart(analysis, quote, symbol, type, chartRows = null, historyProvider = "BiQuote", fitContent = false) {
  const container = el("market-chart"), empty = el("market-chart-empty");
  const externalHistory = Boolean(historyProvider && historyProvider !== "BiQuote");
  const sameSource = selectedAsset()?.quoteSource?.provider === historyProvider;
  const separateMarketData = externalHistory && !sameSource;
  const openTrade = state.journal.find(trade => trade.status === "OPEN" && trade.symbol === symbol);
  const levelsPlan = openTrade || analysis?.plan;
  const bars = chartRows || analysis?.bars || [];
  const interval = el("market-interval").value;
  const signalLegend = el("current-signal-legend");
  el("chart-live-legend").hidden = separateMarketData;
  el("chart-source-legend").hidden = !externalHistory;
  el("chart-source-legend").textContent = externalHistory
    ? `${historyProvider} candles · ${sameSource ? "same-source quote and analysis" : "BiQuote quote/signals separate"}` : "";
  const currentSide = analysis?.signalMode === "trend" ? analysis.watchSide : analysis?.signalSide;
  signalLegend.hidden = separateMarketData || !["long", "short"].includes(currentSide);
  signalLegend.textContent = signalLegend.hidden ? "" : `${analysis.signalMode === "trend" ? "TREND WATCH" : "STRICT SIGNAL"} · ${currentSide.toUpperCase()}`;
  const drawable = bars.filter(bar => [bar.time, bar.open, bar.high, bar.low, bar.close].every(value => Number.isFinite(Number(value))));
  if (drawable.length < 2) {
    clearMarketChart();
    empty.textContent = "NO DATA · Not enough closed candles to draw the selected market.";
    return;
  }
  try {
    const chart = createMarketChart(), library = window.LightweightCharts;
    const key = `${symbol}:${interval}`;
    const data = drawable.map(bar => ({
      time: Math.floor(Number(bar.time) / 1000), open: Number(bar.open), high: Number(bar.high),
      low: Number(bar.low), close: Number(bar.close),
    }));
    candleSeries.setData(data);
    if (key !== chartMarketKey || fitContent) {
      chart.timeScale().fitContent();
      chartFittedVisible = container.clientWidth > 1;
    }
    chartMarketKey = key;
    for (const line of chartPriceLines) candleSeries.removePriceLine(line);
    chartPriceLines = [];
    const levels = separateMarketData ? [] : [
      [levelsPlan?.entry, "ENTRY", "#c7ddd6"], [levelsPlan?.stop, "STOP", "#feafb2"],
      [levelsPlan?.target, "TARGET", "#72f6ce"], [quoteIsFresh(quote) ? Number(quote.mid) : null, "LIVE", "#f3cc87"],
    ];
    for (const [rawPrice, title, color] of levels) {
      const price = Number(rawPrice);
      if (!Number.isFinite(price) || price <= 0) continue;
      chartPriceLines.push(candleSeries.createPriceLine({
        price, color, lineWidth: 1, lineStyle: library.LineStyle.Dashed,
        axisLabelVisible: true, title,
      }));
    }
    const visibleTimes = new Set(data.map(bar => bar.time));
    const markers = [];
    const signalTime = Math.floor(Number(analysis?.lastClosedBar?.time) / 1000);
    if (!separateMarketData && ["long", "short"].includes(currentSide) && visibleTimes.has(signalTime)) markers.push({
      time: signalTime,
      position: currentSide === "long" ? "belowBar" : "aboveBar",
      color: currentSide === "long" ? "#72f6ce" : "#feafb2",
      shape: currentSide === "long" ? "arrowUp" : "arrowDown",
      text: analysis.signalMode === "trend" ? `WATCH ${currentSide.toUpperCase()}` : currentSide.toUpperCase(),
      size: 2,
    });
    markerPlugin?.setMarkers(markers);
    container.setAttribute("aria-label", `${symbol} ${interval} candlestick chart${separateMarketData ? ` using ${historyProvider} candles; quote and signals use BiQuote` : ` with ${sameSource ? historyProvider : "BiQuote"} quote and paper levels`}`);
    empty.hidden = true;
  } catch {
    empty.hidden = false;
    empty.textContent = "Interactive chart unavailable. Market data and paper analysis are unaffected.";
  }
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

async function fetchMarketQuote(symbol, source = null) {
  const quoteSource = source || state.assets.find(row => row.name === symbol && row.type === "Crypto")?.quoteSource;
  if (quoteSource) return fetchPublicQuote(quoteSource);
  const data = await getJson(quoteUrl([symbol]));
  const quote = data[symbol] || Object.values(data)[0] || null;
  return quote ? { ...quote, localReceivedAt: Date.now() } : null;
}

function cacheCandleRows(symbol, interval, rows) {
  state.candleCache[`${symbol}:${interval}`] = { rows, fetchedAt: Date.now() };
}

async function runTimeframeScan(force = false) {
  if (!state.symbol) return;
  const symbol = state.symbol;
  const asset = selectedAsset();
  const source = asset?.quoteSource ? asset.historySource : null;
  const indicators = readIndicators();
  const activeModel = state.learning.marketKey === `${state.symbol}:${el("market-interval").value}` && validModel(state.learning.model)
    ? state.learning.model : null;
  const key = `${state.symbol}:${state.signalMode}:${JSON.stringify(indicators)}:${activeModel ? modelKey(state.symbol, el("market-interval").value, activeModel) : "baseline"}`;
  if (!force && state.timeframeScan.key === key && Date.now() - state.timeframeScan.updatedAt < 60_000) {
    renderTimeframeScan();
    return;
  }
  const requestId = ++state.timeframeScan.requestId;
  state.timeframeScan.busy = true;
  renderTimeframeScan();
  const intervals = [...new Set([...SCAN_INTERVALS, ...SCAN_INTERVALS.map(higherTimeframeFor)])];
  const results = new Map();
  await Promise.all(intervals.map(async interval => {
    const cached = state.candleCache[`${symbol}:${interval}`];
    if (!force && cached && Date.now() - cached.fetchedAt < 45_000) {
      results.set(interval, { bars: cached.rows });
      return;
    }
    try {
      const response = source
        ? await fetchHistoryPage(source, interval)
        : await getJson(candleUrl(symbol, interval));
      const bars = Array.isArray(response.bars) ? response.bars : [];
      cacheCandleRows(symbol, interval, bars);
      results.set(interval, { bars });
    } catch (error) {
      results.set(interval, { error });
    }
  }));
  if (requestId !== state.timeframeScan.requestId) return;
  const options = {
    signalMode: state.signalMode, direction: "auto", indicators,
    stopAtrMultiple: Number(el("risk-atr").value) || 1.5,
    rewardRisk: Number(el("risk-reward").value) || 2,
  };
  const rows = SCAN_INTERVALS.map(interval => {
    const base = results.get(interval), higher = results.get(higherTimeframeFor(interval));
    const error = base?.error || higher?.error;
    if (error) return { interval, status: "error", side: "none", label: "ERROR", message: error.message, efficiency: null, selected: 0, aligned: 0 };
    const analysis = analyzeMarket(base?.bars || [], higher?.bars || [], state.quote, { ...options, interval });
    if (!analysis.readout) return {
      interval, status: "insufficient", side: "none", label: "NO DATA", message: analysis.reason,
      efficiency: null, selected: 0, aligned: 0,
    };
    const side = state.signalMode === "trend" ? analysis.watchSide : analysis.signalSide;
    const choppy = /choppy|compressed/i.test(analysis.readout.filterReason || "");
    return {
      interval, status: "ready", side,
      label: ["long", "short"].includes(side) ? `${side.toUpperCase()} ${state.signalMode === "trend" ? "WATCH" : "SIGNAL"}` : choppy ? "CHOPPY" : "WAIT",
      message: analysis.reason,
      efficiency: Number.isFinite(analysis.readout.quality?.efficiency) ? analysis.readout.quality.efficiency : null,
      selected: analysis.readout.confluence.selected,
      aligned: analysis.readout.confluence.aligned,
    };
  });
  state.timeframeScan.rows = rows;
  state.timeframeScan.key = key;
  state.timeframeScan.updatedAt = Date.now();
  state.timeframeScan.busy = false;
  renderTimeframeScan();
  renderHomeSummary();
}

function clearAnalysis(message = "Loading closed candles and current quote.", noData = false) {
  state.quote = null;
  state.bars = [];
  state.higherBars = [];
  state.analysis = null;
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
  clearMarketChart();
  if (currentChartHistory()?.rows.length) drawCurrentChart();
  el("market-chart-empty").textContent = noData ? `NO DATA · ${message}` : message;
  el("current-signal-legend").hidden = true;
  renderAutoPaperStatus();
  renderPrimarySignalState(null, null);
}

async function loadAnalysis() {
  if (!state.symbol) return;
  if (navigator.onLine === false) {
    setFeedStatus("offline", "OFFLINE · LAST DATA KEPT");
    return;
  }
  const requestId = ++state.requestId;
  const symbol = state.symbol;
  const asset = selectedAsset();
  const publicSource = asset?.quoteSource ? asset.historySource : null;
  const interval = el("market-interval").value;
  const marketKey = `${symbol}:${interval}`;
  if (state.chartHistory.key !== marketKey) {
    state.chartHistory = { key: marketKey, checked: false, loading: false, source: asset?.historySource || null, rows: [], hasMore: false, error: "" };
  }
  startChartHistory();
  const marketChanged = state.learning.marketKey !== marketKey;
  if (marketChanged) {
    Object.assign(state.learning, { marketKey, signature: "", model: null, result: null });
    state.autoPaper.initialized = false;
    state.historicalReplay = { signature: "", result: null };
    renderHistoricalReplay();
    renderLearning();
  }
  if (state.timeframeScan.key && !state.timeframeScan.key.startsWith(`${state.symbol}:`)) {
    state.timeframeScan.requestId++;
    Object.assign(state.timeframeScan, { key: "", updatedAt: 0, busy: false, rows: [] });
    renderTimeframeScan();
  }
  const button = el("market-refresh");
  button.disabled = true;
  button.textContent = "Updating…";
  el("instrument-title").textContent = `${symbol} · ${state.assetClass}`;
  setFeedStatus("loading", "UPDATING MARKET DATA");
  if (marketChanged || !state.analysis) clearAnalysis();
  const higherInterval = higherTimeframeFor(interval);
  try {
    const [base, higher, quotes] = await Promise.all([
      publicSource ? fetchHistoryPage(publicSource, interval) : getJson(candleUrl(symbol, interval)),
      publicSource ? fetchHistoryPage(publicSource, higherInterval) : getJson(candleUrl(symbol, higherInterval)),
      publicSource ? fetchPublicQuote(asset.quoteSource) : getJson(quoteUrl([symbol])),
    ]);
    if (requestId !== state.requestId) return;
    state.bars = base.bars || [];
    state.higherBars = higher.bars || [];
    cacheCandleRows(symbol, interval, state.bars);
    if (higherInterval) cacheCandleRows(symbol, higherInterval, state.higherBars);
    const fetchedQuote = publicSource ? quotes : quotes[symbol] || Object.values(quotes)[0] || null;
    state.quote = fetchedQuote ? { ...fetchedQuote, localReceivedAt: Date.now() }
      : state.quoteBySymbol[state.symbol] || null;
    if (fetchedQuote) state.quoteBySymbol[state.symbol] = state.quote;
    state.lastGoodAt = Date.now();
    applyAnalysis();
    clearRecovery();
    runLearning();
    runHistoricalReplay();
    processAutoPaperSignal();
    runTimeframeScan();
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
      clearAnalysis(error instanceof TypeError ? "Could not reach the market feed. Your last saved paper history is untouched; try again when connected." : error.message, true);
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
      makeCell(`${trade.side.toUpperCase()} · ${trade.status}`, `Entry ${priceText(trade.entry, trade.symbol, trade.assetClass)}${trade.riskAmount !== null && trade.riskAmount !== undefined && Number.isFinite(Number(trade.riskAmount)) ? ` · risk $${Number(trade.riskAmount).toFixed(2)}` : ""}${trade.sizeUnits !== null && trade.sizeUnits !== undefined && Number.isFinite(Number(trade.sizeUnits)) ? ` · ${Number(trade.sizeUnits).toPrecision(4)} units` : ""}`),
      makeCell("STOP", `${priceText(trade.stop, trade.symbol, trade.assetClass)} · ${trade.stopStage || "INITIAL"}`),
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
  renderJournalEquity();
  renderSignalFeed();
  renderHomeSummary();
  const openForSymbol = state.journal.some(trade => trade.status === "OPEN" && trade.symbol === state.symbol);
  const dailyPaused = dailyPaperLossGuard(state.journal, state.paperRisk.dailyLossLimitPct).paused;
  const cooling = Date.now() < paperCooldownUntil(state.journal, state.symbol, interval);
  el("paper-open").disabled = !state.analysis?.plan || !quoteIsFresh(state.quote) || openForSymbol || dailyPaused || cooling;
  el("paper-open").textContent = openForSymbol ? "Paper position already open"
    : dailyPaused ? "Paused · daily loss limit" : cooling ? "Paused · cooldown" : "Log paper trade";
  renderAutoPaperStatus();
}

function recordPaperTrade(plan, automatic = false, metadata = {}) {
  const asset = selectedAsset(), quote = state.quote;
  const hasOpenTrade = state.journal.some(row => row.status === "OPEN" && row.symbol === state.symbol);
  const riskValid = plan && (plan.side === "long"
    ? plan.stop < plan.entry && plan.target > plan.entry && plan.rewardRisk >= 2
    : plan.side === "short" && plan.stop > plan.entry && plan.target < plan.entry && plan.rewardRisk >= 2);
  const daily = dailyPaperLossGuard(state.journal, state.paperRisk.dailyLossLimitPct);
  const interval = el("market-interval").value;
  const cooldown = paperCooldownUntil(state.journal, state.symbol, interval);
  if (daily.paused) {
    setFeedStatus("stale", "PAPER ENTRIES PAUSED · DAILY LOSS LIMIT");
    renderAutoPaperStatus();
    return false;
  }
  if (Date.now() < cooldown) {
    setFeedStatus("stale", "PAPER ENTRIES PAUSED · COOLDOWN");
    return false;
  }
  if (!asset || !riskValid || !quoteIsFresh(quote) || (!automatic && hasOpenTrade)
    || automatic && metadata.signalId && state.journal.some(row => row.signalId === metadata.signalId)) return false;
  if (state.journal.filter(row => row.status === "OPEN" && row.symbol === state.symbol).length >= MAX_OPEN_AUTO_PAPER) {
    setFeedStatus("stale", "AUTO PAPER OPEN-POSITION CAP REACHED");
    return false;
  }
  const sizing = paperRiskBudget(plan, state.paperRisk, { symbol: asset.name, type: asset.type });
  if (!sizing) return false;
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  const model = validModel(state.learning.model) ? state.learning.model
    : { ...DEFAULT_MODEL, ...readIndicators(), stopAtrMultiple: plan.stopAtrMultiple, rewardRisk: plan.rewardRisk };
  state.journal.push({
    id, symbol: asset.name, description: asset.description || asset.name, assetClass: asset.type,
    quoteSource: asset.quoteSource || null,
    side: plan.side.toUpperCase(), entry: plan.entry, stop: plan.stop, target: plan.target,
    risk: plan.risk, initialStop: plan.stop, initialRisk: plan.risk,
    atrAtEntry: plan.stopAtrMultiple > 0 ? plan.risk / plan.stopAtrMultiple : null,
    stopAtrMultiple: plan.stopAtrMultiple, bestPrice: plan.entry, stopStage: "INITIAL",
    interval, signalId: automatic ? metadata.signalId || null : null,
    signalType: automatic ? metadata.signalType || "fresh EMA crossover" : "manual",
    automatic, learningKey: modelKey(asset.name, interval, model), learningParams: { ...model },
    accountSizeAtEntry: sizing.accountSize, riskPercentAtEntry: sizing.riskPercent,
    riskAmount: sizing.riskAmount, sizeUnits: sizing.sizeUnits,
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
  recordPaperTrade(state.analysis?.plan, false);
}

function logPaperDirection(side) {
  const options = getOptions();
  const plan = buildPlan(side, state.quote, state.analysis?.atr, options.stopAtrMultiple, options.rewardRisk);
  if (!plan) {
    setFeedStatus("stale", "PAPER ENTRY NEEDS FRESH DATA AND ATR");
    return;
  }
  recordPaperTrade(plan, false);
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
  const openPositions = state.journal.filter(trade => trade.status === "OPEN" && trade.symbol === state.symbol).length;
  const daily = dailyPaperLossGuard(state.journal, state.paperRisk.dailyLossLimitPct);
  const cooldownUntil = paperCooldownUntil(state.journal, state.symbol, options.interval);
  const signalType = state.signalMode === "trend" ? "trend breakout" : "fresh EMA crossover";
  const signalId = side === "none" ? "" : `${marketKey}:${barTime}:${side}:${signalType}`;
  const alreadyRecorded = signalId !== "" && state.journal.some(trade => trade.signalId === signalId);
  if (!canAutoPaperEnter({
    enabled: state.autoPaper.enabled, direction: options.direction, signalSide: side,
    barTime, quote: state.quote, alreadyRecorded, openPositions,
    dailyLossPaused: daily.paused, cooldownUntil,
  })) {
    state.autoPaper.message = daily.paused ? "PAUSED · DAILY LOSS LIMIT"
      : openPositions >= MAX_OPEN_AUTO_PAPER ? "ON · POSITION OPEN · WAITING"
        : barTime < cooldownUntil ? "PAUSED · COOLDOWN" : "ON · SCANNING FOR SIGNALS";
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
    const quote = await fetchMarketQuote(trade.symbol, trade.quoteSource);
    if (!quoteIsFresh(quote)) throw new Error("No fresh quote; the paper position was not closed.");
    const exit = Number(trade.side === "LONG" ? quote.bid || quote.mid : quote.ask || quote.mid);
    const { pnlPct, pnlR } = paperPnl(trade, exit);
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
    const [rows, publicMarkets] = await Promise.all([
      getJson(`${API}/active`),
      listPublicCryptoMarkets().then(markets => {
        state.publicMarketError = "";
        return markets;
      }).catch(error => {
        state.publicMarketError = error.message || "Public exchange listings are unavailable.";
        return [];
      }),
    ]);
    if (!Array.isArray(rows)) throw new Error("Market feed returned an invalid instrument list.");
    state.assets = mergeMarketAssets(rows, publicMarkets);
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

function startChartHistory() {
  const history = state.chartHistory;
  if (history.checked || history.loading) {
    renderHistoryStatus();
    return;
  }
  history.checked = true;
  if (state.assetClass !== "Crypto") {
    renderHistoryStatus();
    return;
  }
  if (selectedAsset()?.quoteSource) {
    history.loading = true;
    renderHistoryStatus();
    return;
  }
  void loadChartHistory(history);
}

async function loadChartHistory(history, older = false) {
  if (history.loading || older && !history.hasMore) return;
  history.loading = true;
  history.error = "";
  renderHistoryStatus();
  try {
    if (!history.source) history.source = await findHistorySource(state.symbol, state.assetClass);
    if (state.chartHistory !== history) return;
    if (!history.source) {
      history.loading = false;
      renderHistoryStatus();
      return;
    }
    const oldest = history.rows[0]?.time;
    const page = await fetchHistoryPage(history.source, el("market-interval").value,
      older && Number.isFinite(oldest) ? { endTime: oldest - 1 } : {});
    if (state.chartHistory !== history) return;
    history.rows = mergeHistoryBars(history.rows, page.bars);
    history.hasMore = page.hasMore && page.bars.length > 0;
    history.loading = false;
    renderHistoryStatus();
    drawCurrentChart(true);
  } catch (error) {
    if (state.chartHistory !== history) return;
    history.loading = false;
    history.error = error.message || "Public crypto history could not be loaded.";
    renderHistoryStatus();
  }
}

function updateClosedTrades(quotes) {
  let changed = false;
  let closed = false;
  for (const trade of state.journal) {
    if (trade.status !== "OPEN") continue;
    const management = managePaperTrade(trade, quotes[trade.symbol]);
    if (!management) continue;
    if (!management.exit) {
      if (management.updates && Object.entries(management.updates).some(([key, value]) => trade[key] !== value)) {
        Object.assign(trade, management.updates);
        changed = true;
      }
      continue;
    }
    const exit = management.exit;
    Object.assign(trade, {
      exit: exit.exit,
      pnlPct: exit.pnlPct,
      pnlR: exit.pnlR,
      exitReason: exit.reason,
      closedAt: exit.closedAt,
      status: "CLOSED",
    });
    closed = true;
    if (exit.reason === "STOP LOSS" || exit.reason === "TAKE PROFIT") {
      announceTradeEvent(exit.reason === "STOP LOSS" ? "STOP_LOSS" : "TAKE_PROFIT", trade,
        `${exit.reason} reached at ${priceText(exit.exit, trade.symbol, trade.assetClass)} (${exit.pnlPct > 0 ? "+" : ""}${exit.pnlPct.toFixed(2)}%)`);
    }
    changed = true;
  }
  if (changed) {
    saveJournal();
    renderJournal();
    applyAnalysis();
  }
  return { changed, closed };
}

async function refreshLiveQuotes() {
  if (state.refreshingQuotes || !state.symbol) return;
  state.refreshingQuotes = true;
  const requestedSymbol = state.symbol;
  const openSymbols = state.journal.filter(trade => trade.status === "OPEN").map(trade => trade.symbol);
  const homeSymbols = state.favorites.filter(row => row.type === "Crypto").slice(0, 3).map(row => row.symbol);
  const symbols = [...new Set([requestedSymbol, ...openSymbols, ...homeSymbols])].slice(0, 25);
  try {
    const exchangeAssets = symbols.map(symbol => {
      const asset = state.assets.find(row => row.name === symbol && row.type === "Crypto");
      const trade = state.journal.find(row => row.status === "OPEN" && row.symbol === symbol);
      const quoteSource = asset?.quoteSource || trade?.quoteSource;
      return quoteSource ? { name: symbol, quoteSource } : null;
    }).filter(Boolean);
    const exchangeSymbols = new Set(exchangeAssets.map(asset => asset.name));
    const biquoteSymbols = symbols.filter(symbol => !exchangeSymbols.has(symbol));
    const tasks = [];
    if (biquoteSymbols.length) tasks.push({ symbols: biquoteSymbols, promise: getJson(quoteUrl(biquoteSymbols)) });
    for (const asset of exchangeAssets) tasks.push({ symbols: [asset.name], promise: fetchPublicQuote(asset.quoteSource) });
    const results = await Promise.allSettled(tasks.map(task => task.promise));
    let requestedError = null;
    for (let index = 0; index < results.length; index++) {
      const result = results[index], task = tasks[index];
      if (result.status === "rejected") {
        if (task.symbols.includes(requestedSymbol)) requestedError = result.reason;
        continue;
      }
      const receivedAt = Date.now();
      if (task.symbols.length === 1 && exchangeSymbols.has(task.symbols[0])) {
        state.quoteBySymbol[task.symbols[0]] = { ...result.value, localReceivedAt: receivedAt };
      } else {
        for (const [symbol, quote] of Object.entries(result.value)) state.quoteBySymbol[symbol] = { ...quote, localReceivedAt: receivedAt };
      }
    }
    if (requestedError) throw requestedError;
    if (requestedSymbol === state.symbol && state.quoteBySymbol[state.symbol]) {
      state.quote = state.quoteBySymbol[state.symbol];
      if (state.bars.length && state.higherBars.length) {
        applyAnalysis();
        processAutoPaperSignal();
      }
    }
    const paperUpdate = updateClosedTrades(state.quoteBySymbol);
    if (paperUpdate.closed) {
      state.learning.signature = "";
      runLearning(true);
    }
    renderHomeSummary();
    renderTimeframeScan();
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
  document.addEventListener("click", event => {
    if (event.target.closest?.("#market-picker-open")) {
      const picker = el("market-picker");
      if (!picker.open) picker.showModal();
      return;
    }
    if (event.target.closest?.("#trade-signal-pill")) {
      const details = el("trade-signal-details"), pill = el("trade-signal-pill");
      details.hidden = !details.hidden;
      pill.setAttribute("aria-expanded", String(!details.hidden));
      return;
    }
    if (event.target.closest?.("#trade-buy-button")) {
      logPaperDirection("long");
      return;
    }
    if (event.target.closest?.("#trade-sell-button")) {
      logPaperDirection("short");
      return;
    }
    if (event.target.closest?.("#close-current-position")) {
      const trade = state.journal.filter(row => row.status === "OPEN" && row.symbol === state.symbol)
        .sort((a, b) => Date.parse(b.openedAt || "") - Date.parse(a.openedAt || ""))[0];
      if (trade) void closePaperTrade(trade.id);
      return;
    }
    const tradeInterval = event.target.closest?.("[data-trade-interval]");
    if (tradeInterval) {
      el("market-interval").value = tradeInterval.dataset.tradeInterval;
      document.querySelectorAll("[data-trade-interval]").forEach(button => {
        button.setAttribute("aria-pressed", String(button === tradeInterval));
      });
      loadAnalysis();
      return;
    }
    const timeframeButton = event.target.closest?.("[data-scan-interval]");
    if (timeframeButton) {
      event.preventDefault();
      el("market-interval").value = timeframeButton.dataset.scanInterval;
      document.querySelectorAll("[data-trade-interval]").forEach(button => {
        button.setAttribute("aria-pressed", String(button.dataset.tradeInterval === timeframeButton.dataset.scanInterval));
      });
      window.dispatchEvent(new CustomEvent("aurelia:navigate", { detail: { page: "trade" } }));
      loadAnalysis();
      return;
    }
    const watchButton = event.target.closest?.("[data-open-symbol]");
    if (!watchButton) return;
    event.preventDefault();
    state.assetClass = watchButton.dataset.openType;
    document.querySelectorAll(".asset-tab").forEach(tab => {
      const active = tab.dataset.asset === state.assetClass;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    el("asset-search").value = "";
    renderCategories();
    renderSymbols(watchButton.dataset.openSymbol);
    window.dispatchEvent(new CustomEvent("aurelia:navigate", { detail: { page: "trade" } }));
  });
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
  el("asset-search").addEventListener("input", () => renderSymbols(state.symbol, { load: false }));
  el("asset-symbol").addEventListener("change", () => {
    if (!el("asset-symbol").value) return;
    state.symbol = el("asset-symbol").value;
    el("asset-search").value = "";
    renderSymbols(state.symbol);
    el("market-picker").close();
  });
  el("market-interval").addEventListener("change", () => {
    document.querySelectorAll("[data-trade-interval]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.tradeInterval === el("market-interval").value));
    });
    loadAnalysis();
  });
  el("market-refresh").addEventListener("click", () => {
    const history = currentChartHistory();
    if (history && (!history.source || history.error)) {
      history.checked = false;
      history.error = "";
    }
    loadAnalysis();
  });
  el("load-older-history").addEventListener("click", () => {
    const history = currentChartHistory();
    if (history) void loadChartHistory(history, true);
  });
  el("paper-account-size").value = state.paperRisk.accountSize;
  el("paper-risk-percent").value = state.paperRisk.riskPercent;
  el("paper-daily-loss-limit").value = state.paperRisk.dailyLossLimitPct;
  for (const id of ["paper-account-size", "paper-risk-percent", "paper-daily-loss-limit"]) {
    el(id).addEventListener("change", () => {
      const clamp = (value, min, max, fallback) => Math.min(max, Math.max(min, Number(value) || fallback));
      state.paperRisk = {
        accountSize: clamp(el("paper-account-size").value, 100, 10_000_000, 10_000),
        riskPercent: clamp(el("paper-risk-percent").value, 0.1, 2, 0.5),
        dailyLossLimitPct: clamp(el("paper-daily-loss-limit").value, 0.5, 10, 2),
      };
      el("paper-account-size").value = state.paperRisk.accountSize;
      el("paper-risk-percent").value = state.paperRisk.riskPercent;
      el("paper-daily-loss-limit").value = state.paperRisk.dailyLossLimitPct;
      try { localStorage.setItem(PAPER_RISK_KEY, JSON.stringify(state.paperRisk)); } catch {}
      renderAutoPaperStatus();
      renderTradeExecution();
    });
  }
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
      runTimeframeScan(true);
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
  el("market-favorite-toggle").addEventListener("click", toggleCurrentFavorite);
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
  renderJournal();
  renderHistoricalReplay();
  loadAssets();
  window.addEventListener("aurelia:signal-mode-change", event => {
    if (!["trend", "strict"].includes(event.detail?.mode)) return;
    state.signalMode = event.detail.mode;
    if (state.analysis) applyAnalysis();
    runHistoricalReplay();
    runTimeframeScan(true);
  });
  window.addEventListener("aurelia:page-change", event => {
    if (event.detail?.page === "analyzer") runTimeframeScan();
    if (event.detail?.page === "journal") renderJournal();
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
  window.addEventListener("resize", () => {
    if (state.analysis) drawCurrentChart();
  });
  window.addEventListener("offline", () => setFeedStatus("offline", "OFFLINE · LAST DATA KEPT"));
  window.addEventListener("online", () => state.assets.length ? loadAnalysis() : loadAssets());
  setInterval(refreshLiveQuotes, 10_000);
  setInterval(() => {
    if (state.assets.length) runTimeframeScan();
  }, 60_000);
  setInterval(() => {
     const refreshEvery = { "1m": 15_000, "5m": 30_000, "15m": 60_000, "1h": 180_000, "4h": 300_000 }[el("market-interval").value] || 60_000;
    if (state.assets.length && !el("market-refresh").disabled && Date.now() - state.lastAnalysisAt >= refreshEvery) loadAnalysis();
  }, 5_000);
}

if (typeof document !== "undefined") initMarketDesk();
