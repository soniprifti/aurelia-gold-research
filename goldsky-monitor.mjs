import { DEFAULT_MODEL, replayPaperSignals } from "./adaptive-learner.mjs?v=shared-replay-exports";

const API = "https://biquote.io/api";
export const STORAGE_KEY = "aurelia.goldsky.shared.v2";
export const CONFIG = Object.freeze({
  symbol: "BTCUSD",
  timeframe: "5m",
  higherTimeframe: "15m",
  signalMode: "trend",
  model: Object.freeze({ ...DEFAULT_MODEL, stopAtrMultiple: 1.5, rewardRisk: 2 }),
});

export function timeframeMs(value) {
  const match = /^(\d+)(m|h|d)$/.exec(value);
  if (!match || Number(match[1]) < 1) throw new Error("Unsupported timeframe");
  return Number(match[1]) * ({ m: 60_000, h: 3_600_000, d: 86_400_000 })[match[2]];
}

export function parseCandles(rows, timeframe, now = Date.now()) {
  const duration = timeframeMs(timeframe);
  if (!Array.isArray(rows)) throw new Error("market_data_invalid");
  return rows.filter(row => row && row.isOpen !== true).map(row => {
    const value = row.openTime ?? row.time;
    const openTime = typeof value === "number" ? value : Date.parse(value);
    return {
      openTime,
      closeTime: openTime + duration,
      open: Number(row.open), high: Number(row.high),
      low: Number(row.low), close: Number(row.close),
    };
  }).filter(row => Object.values(row).every(Number.isFinite)
    && row.closeTime <= now && row.open > 0 && row.high > 0 && row.low > 0 && row.close > 0
    && row.low <= row.open && row.open <= row.high && row.low <= row.close && row.close <= row.high)
    .sort((a, b) => a.openTime - b.openTime);
}

export function computeEvents(base, higher, state, cfg = CONFIG) {
  const cursor = state.last_processed_ms;
  const saved = state.position ? [state.position] : [];
  const replay = replayPaperSignals(
    base.map(row => ({ ...row, openTime: new Date(row.openTime).toISOString() })),
    higher.map(row => ({ ...row, openTime: new Date(row.openTime).toISOString() })),
    {
      interval: cfg.timeframe, higherInterval: cfg.higherTimeframe,
      signalMode: cfg.signalMode, model: cfg.model,
      fromTime: cursor, initialPositions: saved, initialPending: state.pending,
      maxOpenPositions: 1,
    },
  );
  if (replay.status !== "ready") throw new Error("market_data_not_ready");
  const duration = timeframeMs(cfg.timeframe);
  const events = [];
  for (const trade of replay.trades) {
    if (cursor === null || cursor === undefined || trade.openedAt > cursor) events.push({
      at: new Date(trade.openedAt).toISOString(), timestamp_ms: trade.openedAt,
      signalAt: trade.signalAt,
      kind: "ENTRY", side: trade.side === "long" ? "BUY" : "SHORT", direction: trade.side,
      price: trade.entry, stop_loss_price: trade.stop, take_profit_price: trade.target,
      trigger: "strategy_entry", pnl_pct: null,
    });
    if (trade.closedAt && (cursor === null || cursor === undefined || trade.closedAt - duration > cursor)) events.push({
      at: new Date(trade.closedAt).toISOString(), timestamp_ms: trade.closedAt,
      signalAt: trade.signalAt,
      kind: "EXIT", side: trade.side === "long" ? "SELL" : "COVER", direction: trade.side,
      price: trade.exit, stop_loss_price: trade.stop, take_profit_price: trade.target,
      trigger: trade.exitReason.toLowerCase().replaceAll(" ", "_"), pnl_pct: trade.pnlPct,
    });
  }
  const position = replay.openPositions[0] || null;
  return {
    events, held: Boolean(position), position,
    entry_price: position?.entry ?? null,
    stop_loss_price: position?.stop ?? null,
    take_profit_price: position?.target ?? null,
    pending: replay.pending,
  };
}

export function emptyState() {
  return {
    version: 3, last_processed_ms: null, in_position: false,
    entry_price: null, stop_loss_price: null, take_profit_price: null,
    last_signal: null, position: null, pending: null, events: [],
  };
}

export function advanceState(state, base, higher, cfg = CONFIG) {
  if (base.length < 100 || higher.length < 30) throw new Error("market_data_not_ready");
  const result = computeEvents(base, higher, state, cfg);
  const replay = state.last_processed_ms == null;
  const events = [...(state.events || []), ...result.events.map(event => ({ ...event, replayed_on_start: replay }))]
    .filter((event, index, rows) => rows.findIndex(row => row.timestamp_ms === event.timestamp_ms && row.kind === event.kind && row.direction === event.direction) === index)
    .slice(-100);
  return {
    version: 3,
    last_processed_ms: base.at(-1).openTime,
    in_position: result.held,
    entry_price: result.entry_price,
    stop_loss_price: result.stop_loss_price,
    take_profit_price: result.take_profit_price,
    position: result.position,
    pending: result.pending,
    last_signal: result.events.at(-1) || state.last_signal || null,
    events,
  };
}

export function quoteIsFresh(quote, now = Date.now()) {
  const receivedAt = Number(quote?.localReceivedAt) || now;
  const age = Number(quote?.quoteAgeSeconds) + Math.max(0, now - receivedAt) / 1000;
  const timestamp = Date.parse(quote?.timestamp || "");
  return Boolean(quote && quote.marketState !== "closed" && quote.stale !== true
    && Number.isFinite(age) && age <= 90 && Number.isFinite(timestamp) && now >= timestamp
    && Number(quote.mid || quote.last || quote.bid || quote.ask) > 0);
}

async function getJson(url) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Market feed returned ${response.status}.`);
  return response.json();
}

async function fetchSnapshot() {
  const candle = (interval, limit) => getJson(`${API}/${CONFIG.symbol}/ohlc?${new URLSearchParams({ interval, limit: String(limit) })}`);
  const quoteUrl = `${API}/latest?symbols=${encodeURIComponent(CONFIG.symbol)}`;
  const [baseData, higherData, quotes] = await Promise.all([
    candle(CONFIG.timeframe, 1000), candle(CONFIG.higherTimeframe, 500), getJson(quoteUrl),
  ]);
  return {
    base: parseCandles(baseData.bars, CONFIG.timeframe),
    higher: parseCandles(higherData.bars, CONFIG.higherTimeframe),
    quote: quotes[CONFIG.symbol] || Object.values(quotes)[0] || null,
  };
}

const el = id => document.getElementById(id);
const money = value => Number.isFinite(Number(value))
  ? new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(Number(value)) : "—";
const localTime = value => value ? new Date(value).toLocaleString() : "—";
let modelState = null, baseBars = [], latestQuote = null, monitorBusy = false, quoteBusy = false;
let monitorStarted = false;

export function pairGoldskyTrades(events) {
  const trades = [];
  let open = null;
  for (const event of [...(Array.isArray(events) ? events : [])].sort((a, b) => a.timestamp_ms - b.timestamp_ms)) {
    if (event.kind === "ENTRY") {
      open = { entry: event, exit: null, status: "OPEN", result: "OPEN", pnlPct: null };
      trades.push(open);
      continue;
    }
    if (event.kind !== "EXIT") continue;
    const pnlValue = event.pnl_pct === null || event.pnl_pct === undefined ? Number.NaN : Number(event.pnl_pct);
    const pnlPct = Number.isFinite(pnlValue) ? pnlValue : null;
    const result = pnlPct === null ? event.trigger === "stop_loss" ? "LOSS"
      : event.trigger === "take_profit" ? "WIN" : "CLOSED"
      : pnlPct > 0 ? "WIN" : pnlPct < 0 ? "LOSS" : "FLAT";
    if (open && !open.exit) Object.assign(open, { exit: event, status: "CLOSED", result, pnlPct });
    else trades.push({ entry: null, exit: event, status: "CLOSED", result, pnlPct });
    open = null;
  }
  return trades;
}

function readState() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return value?.version === 3 && Array.isArray(value.events) ? value : emptyState();
  } catch { return emptyState(); }
}

function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(modelState)); } catch {}
}

function quotePrice(quote) {
  return Number(quote?.mid || quote?.last || (Number(quote?.bid) + Number(quote?.ask)) / 2);
}

function renderEvents(events) {
  const list = el("btc-feed");
  list.replaceChildren();
  const trades = pairGoldskyTrades(events);
  if (!trades.length) {
    const item = document.createElement("li");
    item.textContent = "No model entries in the recent closed-candle window.";
    list.append(item);
    return;
  }
  for (const trade of trades.slice(-8).reverse()) {
    const item = document.createElement("li"), time = document.createElement("time"), detail = document.createElement("span");
    const date = trade.exit?.at || trade.entry?.at;
    time.textContent = date ? new Date(date).toLocaleString() : "—";
    const entryReplay = trade.entry?.replayed_on_start, exitReplay = trade.exit?.replayed_on_start;
    const replay = entryReplay || exitReplay ? " · recent-history replay" : " · new model trade";
    const side = trade.entry?.direction === "short" ? "SHORT" : "LONG";
    const entry = trade.entry ? `entry ${money(trade.entry.price)}` : "entry predates visible history";
    const exit = trade.exit ? `exit ${money(trade.exit.price)} · ${trade.exit.trigger.replaceAll("_", " ")}`
      : `open · stop ${money(trade.entry.stop_loss_price)} · target ${money(trade.entry.take_profit_price)}`;
    const outcome = trade.exit ? `${trade.result}${trade.pnlPct === null ? "" : ` ${trade.pnlPct > 0 ? "+" : ""}${trade.pnlPct.toFixed(2)}%`}` : "OPEN";
    detail.textContent = `${side} · ${outcome} · ${entry} · ${exit}${replay}`;
    item.dataset.result = trade.result.toLowerCase();
    item.append(time, detail);
    list.append(item);
  }
}

function renderMonitor(stateName = "online", note = "") {
  const badge = el("btc-status"), lastBar = baseBars.at(-1), fresh = quoteIsFresh(latestQuote);
  badge.dataset.state = stateName;
  badge.textContent = stateName === "online" ? "LIVE · IN-PAGE" : stateName === "error" ? "FEED ERROR" : "STALE FEED";
  el("btc-price").textContent = lastBar ? money(lastBar.close) : "—";
  el("btc-bar-time").textContent = lastBar ? `${CONFIG.timeframe} closed ${localTime(new Date(lastBar.closeTime).toISOString())}` : "No closed BTC candle yet";
  el("btc-position").textContent = modelState?.in_position ? "SIGNAL OPEN" : "FLAT";
  const current = fresh ? quotePrice(latestQuote) : lastBar?.close;
  const direction = modelState?.position?.side === "short" ? -1 : 1;
  const pnl = modelState?.entry_price && current ? 100 * direction * (current - modelState.entry_price) / modelState.entry_price : null;
  el("btc-unrealized").textContent = modelState?.in_position
    ? `Model P/L ${pnl === null ? "—" : `${pnl > 0 ? "+" : ""}${pnl.toFixed(2)}%`} · entry ${money(modelState.entry_price)}`
    : "No open model signal";
  el("btc-stop").textContent = modelState?.in_position ? money(modelState.stop_loss_price) : "—";
  el("btc-target").textContent = modelState?.in_position ? money(modelState.take_profit_price) : "—";
  el("btc-target-note").textContent = `${CONFIG.model.rewardRisk}R target · scenario only`;
  const source = latestQuote?.source || latestQuote?.exchange || "BiQuote";
  const freshLabel = fresh ? `Live quote ${money(current)} · ${source}` : "Live quote is stale; showing latest closed candle";
  el("btc-summary").textContent = `${note ? `${note} · ` : ""}${freshLabel} · Shared ${CONFIG.signalMode} model · EMA ${CONFIG.model.fast}/${CONFIG.model.slow}, MACD, 15m trend · ${CONFIG.model.stopAtrMultiple} ATR stop / ${CONFIG.model.rewardRisk}R target. Refresh pauses when this tab is closed.`;
  renderEvents(modelState?.events || []);
}

async function refreshMonitor() {
  if (monitorBusy) return;
  monitorBusy = true;
  const button = el("btc-refresh");
  button.disabled = true;
  button.textContent = "Updating BTC monitor...";
  try {
    const { base, higher, quote } = await fetchSnapshot();
    const wasInitialized = modelState.last_processed_ms != null;
    const previousEvents = new Set((modelState.events || []).map(event => `${event.timestamp_ms}:${event.kind}:${event.direction}`));
    modelState = advanceState(modelState, base, higher);
    baseBars = base;
    latestQuote = quote ? { ...quote, localReceivedAt: Date.now() } : null;
    saveState();
    if (wasInitialized) {
      for (const event of modelState.events.filter(row => !previousEvents.has(`${row.timestamp_ms}:${row.kind}:${row.direction}`))) {
        const type = event.kind === "ENTRY" ? "ENTRY" : event.trigger === "stop_loss" ? "STOP_LOSS"
          : event.trigger === "take_profit" ? "TAKE_PROFIT" : null;
        if (!type) continue;
        window.dispatchEvent(new CustomEvent("aurelia:signal", { detail: {
          type,
          title: `${CONFIG.symbol} ${event.kind === "ENTRY" ? `${event.direction.toUpperCase()} ENTRY` : event.trigger === "stop_loss" ? "STOP LOSS" : "TAKE PROFIT"}`,
          body: `${event.trigger.replaceAll("_", " ")} at ${money(event.price)}. Alert-only scenario; not an exchange order or forecast.`,
          tag: `aurelia-${CONFIG.symbol}-${CONFIG.timeframe}-${type.toLowerCase()}-${event.signalAt}`,
        } }));
      }
    }
    const note = wasInitialized ? "BTC model refreshed" : "Model state rebuilt from recent closed candles; no orders placed";
    renderMonitor(quoteIsFresh(latestQuote) ? "online" : "degraded", note);
    if (!quote) throw new Error("No BTC quote was returned by the provider.");
  } catch (error) {
    el("btc-status").dataset.state = "error";
    el("btc-status").textContent = "FEED ERROR";
    el("btc-summary").textContent = `${error.message} The in-page monitor will retry automatically.`;
  } finally {
    monitorBusy = false;
    button.disabled = false;
    button.textContent = "Refresh BTC monitor";
  }
}

async function refreshQuote() {
  if (quoteBusy || !baseBars.length) return;
  quoteBusy = true;
  try {
    const quotes = await getJson(`${API}/latest?symbols=${encodeURIComponent(CONFIG.symbol)}`);
    const quote = quotes[CONFIG.symbol] || Object.values(quotes)[0] || null;
    if (quote) latestQuote = { ...quote, localReceivedAt: Date.now() };
    renderMonitor(quoteIsFresh(latestQuote) ? "online" : "degraded");
  } catch {
    renderMonitor("degraded", "Live quote refresh failed");
  } finally {
    quoteBusy = false;
  }
}

function initMonitor() {
  modelState = readState();
  el("btc-refresh").addEventListener("click", refreshMonitor);
  renderMonitor("degraded", "Connecting to the shared BTC paper model");
  const start = () => {
    if (monitorStarted) return;
    monitorStarted = true;
    renderMonitor("degraded", `Connecting to the BiQuote ${CONFIG.symbol} feed`);
    refreshMonitor();
    setInterval(refreshQuote, 10_000);
    setInterval(refreshMonitor, 60_000);
  };
  start();
}

if (typeof document !== "undefined") initMonitor();
