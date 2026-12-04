const API = "https://biquote.io/api";
export const STORAGE_KEY = "aurelia.goldsky.local.v1";
export const CONFIG = Object.freeze({
  symbol: "BTCUSD",
  timeframe: "5m",
  higherTimeframe: "15m",
  expectedUpsidePct: 25,
  takeProfitCaptureRatio: 0.8,
  stopAtrMultiple: 1.5,
  temaLength: 8,
  macdFast: 8,
  macdSlow: 14,
  macdSignal: 9,
  atrLength: 14,
  useHigherTimeframeFilter: false,
  useMacdFilter: true,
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
    const openTime = Date.parse(row.openTime);
    return {
      openTime,
      closeTime: openTime + duration,
      open: Number(row.open), high: Number(row.high),
      low: Number(row.low), close: Number(row.close),
    };
  }).filter(row => Object.values(row).every(Number.isFinite)
    && row.closeTime <= now && row.open > 0 && row.high > 0 && row.low > 0 && row.close > 0
    && row.low <= row.high)
    .sort((a, b) => a.openTime - b.openTime);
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
    const slice = values.slice(i - length + 1, i + 1);
    if (slice.every(Number.isFinite)) result[i] = slice.reduce((sum, value) => sum + value, 0) / length;
  }
  return result;
}

export function computeEvents(base, higher, state, cfg = CONFIG) {
  const close = base.map(row => row.close);
  const trend = tema(close, cfg.temaLength);
  const macdSlow = ema(close, cfg.macdSlow);
  const macd = ema(close, cfg.macdFast).map((value, i) => value - macdSlow[i]);
  const macdSignal = rollingMean(macd, cfg.macdSignal);
  const htfTrend = tema(higher.map(row => row.close), cfg.temaLength);
  const atr = Array(base.length).fill(Number.NaN);
  for (let i = 0; i < base.length; i++) {
    const previous = i ? close[i - 1] : Number.NaN;
    const tr = i ? Math.max(base[i].high - base[i].low, Math.abs(base[i].high - previous), Math.abs(base[i].low - previous)) : base[i].high - base[i].low;
    atr[i] = i ? tr / cfg.atrLength + atr[i - 1] * (1 - 1 / cfg.atrLength) : tr;
  }

  let higherIndex = 0;
  let held = Boolean(state.in_position), entry = state.entry_price;
  let stop = state.stop_loss_price, target = state.take_profit_price;
  const events = [];
  for (let i = 1; i < base.length; i++) {
    const candle = base[i], stamp = candle.openTime;
    if (state.last_processed_ms != null && stamp <= state.last_processed_ms) continue;
    while (higherIndex + 1 < higher.length && higher[higherIndex + 1].closeTime <= candle.closeTime) higherIndex++;
    const htfAllowed = !cfg.useHigherTimeframeFilter || (higherIndex > 0 && htfTrend[higherIndex] >= htfTrend[higherIndex - 1]);
    const rising = trend[i] >= trend[i - 1], falling = trend[i] < trend[i - 1];
    const buyAllowed = !cfg.useMacdFilter || macd[i] >= macdSignal[i];
    const sellAllowed = !cfg.useMacdFilter || macd[i] < macdSignal[i];
    let event = null, exitReason = null, exitPrice = candle.close;
    const stopHit = held && stop != null && candle.low <= stop;
    const targetHit = held && target != null && candle.high >= target;
    if (stopHit) { exitReason = "stop_loss"; exitPrice = Math.min(candle.open, stop); }
    else if (targetHit) { exitReason = "take_profit"; exitPrice = Math.max(candle.open, target); }
    else if (held && falling && sellAllowed) exitReason = "strategy_exit";

    if (!held && rising && buyAllowed && htfAllowed && Number.isFinite(atr[i])) {
      entry = candle.close;
      stop = Math.max(0, entry - cfg.stopAtrMultiple * atr[i]);
      target = entry * (1 + cfg.expectedUpsidePct * cfg.takeProfitCaptureRatio / 100);
      event = {
        at: new Date(candle.openTime).toISOString(), side: "BUY", price: entry,
        stop_loss_price: stop, take_profit_price: target,
        expected_upside_scenario_pct: cfg.expectedUpsidePct,
        take_profit_pct: cfg.expectedUpsidePct * cfg.takeProfitCaptureRatio,
        trigger: "strategy_entry", pnl_pct: null,
      };
      held = true;
    } else if (held && exitReason) {
      const pnl = entry ? 100 * (exitPrice - entry) / entry : null;
      event = {
        at: new Date(candle.openTime).toISOString(), side: "SELL", price: exitPrice,
        stop_loss_price: stop, take_profit_price: target, trigger: exitReason,
        both_levels_touched: Boolean(stopHit && targetHit), pnl_pct: pnl,
      };
      held = false; entry = null; stop = null; target = null;
    }
    if (event) events.push({ ...event, timestamp_ms: stamp, in_position_after: held });
  }
  return { events, held, entry_price: entry, stop_loss_price: stop, take_profit_price: target };
}

export function emptyState() {
  return {
    version: 2, last_processed_ms: null, in_position: false,
    entry_price: null, stop_loss_price: null, take_profit_price: null,
    last_signal: null, events: [],
  };
}

export function advanceState(state, base, higher, cfg = CONFIG) {
  if (base.length < 100 || higher.length < 30) throw new Error("market_data_not_ready");
  const result = computeEvents(base, higher, state, cfg);
  const replay = state.last_processed_ms == null;
  const events = [...(state.events || []), ...result.events.map(event => ({ ...event, replayed_on_start: replay }))]
    .filter((event, index, rows) => rows.findIndex(row => row.timestamp_ms === event.timestamp_ms && row.side === event.side) === index)
    .slice(-100);
  return {
    version: 2,
    last_processed_ms: base.at(-1).openTime,
    in_position: result.held,
    entry_price: result.entry_price,
    stop_loss_price: result.stop_loss_price,
    take_profit_price: result.take_profit_price,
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

function readState() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return value?.version === 2 && Array.isArray(value.events) ? value : emptyState();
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
  if (!events.length) {
    const item = document.createElement("li");
    item.textContent = "No matching signals in the recent closed-candle window.";
    list.append(item);
    return;
  }
  for (const event of [...events].reverse().slice(0, 8)) {
    const item = document.createElement("li"), time = document.createElement("time"), detail = document.createElement("span");
    time.textContent = event.at ? new Date(event.at).toLocaleString() : "—";
    const levels = event.side === "BUY" ? ` · stop ${money(event.stop_loss_price)} · target ${money(event.take_profit_price)}` : "";
    const replay = event.replayed_on_start ? " · recent-history replay" : "";
    detail.textContent = `${event.side} ${money(event.price)} · ${event.trigger.replaceAll("_", " ")}${levels}${replay}`;
    item.dataset.side = event.side.toLowerCase();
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
  const pnl = modelState?.entry_price && current ? 100 * (current - modelState.entry_price) / modelState.entry_price : null;
  el("btc-unrealized").textContent = modelState?.in_position
    ? `Model P/L ${pnl === null ? "—" : `${pnl > 0 ? "+" : ""}${pnl.toFixed(2)}%`} · entry ${money(modelState.entry_price)}`
    : "No open model signal";
  el("btc-stop").textContent = modelState?.in_position ? money(modelState.stop_loss_price) : "—";
  el("btc-target").textContent = modelState?.in_position ? money(modelState.take_profit_price) : "—";
  const targetPct = CONFIG.expectedUpsidePct * CONFIG.takeProfitCaptureRatio;
  el("btc-target-note").textContent = `+${targetPct.toFixed(2)}% scenario target · not a forecast`;
  const source = latestQuote?.source || latestQuote?.exchange || "BiQuote";
  const freshLabel = fresh ? `Live quote ${money(current)} · ${source}` : "Live quote is stale; showing latest closed candle";
  el("btc-summary").textContent = `${note ? `${note} · ` : ""}${freshLabel} · Closed ${CONFIG.timeframe} candles · TEMA(${CONFIG.temaLength}) and MACD(${CONFIG.macdFast}/${CONFIG.macdSlow}/${CONFIG.macdSignal}) · No 4h filter. Refresh pauses when this tab is closed.`;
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
    const previousEvents = new Set((modelState.events || []).map(event => `${event.timestamp_ms}:${event.side}`));
    modelState = advanceState(modelState, base, higher);
    baseBars = base;
    latestQuote = quote ? { ...quote, localReceivedAt: Date.now() } : null;
    saveState();
    window.dispatchEvent(new CustomEvent("aurelia:goldsky-events", { detail: {
      symbol: CONFIG.symbol, interval: CONFIG.timeframe, events: modelState.events,
    } }));
    if (wasInitialized) {
      for (const event of modelState.events.filter(row => !previousEvents.has(`${row.timestamp_ms}:${row.side}`))) {
        window.dispatchEvent(new CustomEvent("aurelia:signal", { detail: {
          title: `${CONFIG.symbol} ${event.side} model update`,
          body: `${event.trigger.replaceAll("_", " ")}. Alert-only scenario; not an exchange order or forecast.`,
          tag: `aurelia-goldsky-${event.timestamp_ms}-${event.side}`,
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
  renderMonitor("degraded", "Open Tools & research to start this additional BTC monitor");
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
