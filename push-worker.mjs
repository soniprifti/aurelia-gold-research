import { GRACEX, DEFAULT_MODEL, HIGHER_INTERVAL, SCAN_INTERVALS, TIMEFRAME_PROFILES, validModel } from "./gracex.mjs";

const ALLOWED_INTERVALS = new Set(["1m", "5m", "15m", "1h", "4h"]);
const STOP_EXIT_REASONS = new Set(["STOP LOSS", "BREAKEVEN STOP", "TRAILING STOP"]);
const encoder = new TextEncoder();
const JOURNAL_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_REQUEST_BYTES = 1024 * 1024;

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlToBytes(value) {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function joinBytes(...values) {
  const output = new Uint8Array(values.reduce((total, value) => total + value.length, 0));
  let offset = 0;
  for (const value of values) { output.set(value, offset); offset += value.length; }
  return output;
}

async function hmac(keyBytes, message) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
}

async function hkdfExpand(prk, info, length) {
  const output = new Uint8Array(length);
  let previous = new Uint8Array(0), offset = 0, counter = 1;
  while (offset < length) {
    previous = await hmac(prk, joinBytes(previous, info, Uint8Array.of(counter++)));
    const count = Math.min(previous.length, length - offset);
    output.set(previous.subarray(0, count), offset);
    offset += count;
  }
  return output;
}

async function hashId(value) {
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

function publicKeyFromJwk(jwk) {
  return bytesToBase64Url(joinBytes(Uint8Array.of(4), base64UrlToBytes(jwk.x), base64UrlToBytes(jwk.y)));
}

async function createVapidJwt(audience, privateJwk, subject, now = Date.now()) {
  const header = bytesToBase64Url(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = bytesToBase64Url(encoder.encode(JSON.stringify({
    aud: audience, exp: Math.floor(now / 1000) + 12 * 60 * 60, sub: subject,
  })));
  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey("jwk", privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(signingInput));
  return `${signingInput}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

async function encryptWebPushPayload(subscription, payload) {
  const clientPublicBytes = base64UrlToBytes(subscription.keys.p256dh);
  const authSecret = base64UrlToBytes(subscription.keys.auth);
  const clientPublicKey = await crypto.subtle.importKey("raw", clientPublicBytes,
    { name: "ECDH", namedCurve: "P-256" }, false, []);
  const serverKeys = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const serverPublicKey = new Uint8Array(await crypto.subtle.exportKey("raw", serverKeys.publicKey));
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: clientPublicKey }, serverKeys.privateKey, 256,
  ));

  const authPrk = await hmac(authSecret, sharedSecret);
  const keyInfo = joinBytes(encoder.encode("WebPush: info\0"), clientPublicBytes, serverPublicKey);
  const inputKey = await hkdfExpand(authPrk, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const contentPrk = await hmac(salt, inputKey);
  const contentKey = await hkdfExpand(contentPrk, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(contentPrk, encoder.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  const plaintext = joinBytes(encoder.encode(payload), Uint8Array.of(2));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, key, plaintext));

  const record = new Uint8Array(16 + 4 + 1 + serverPublicKey.length + ciphertext.length);
  record.set(salt, 0);
  record.set(Uint8Array.of(0, 0, 16, 0), 16);
  record[20] = serverPublicKey.length;
  record.set(serverPublicKey, 21);
  record.set(ciphertext, 21 + serverPublicKey.length);
  return record;
}

function normalizedConfig(value = {}) {
  const interval = ALLOWED_INTERVALS.has(value.interval) ? value.interval : "15m";
  const model = GRACEX.modelFor(interval, validModel(value.model) ? value.model : {});
  const side = ["long", "short"].includes(value.currentSide) ? value.currentSide : "none";
  const lastBarTime = Number(value.lastBarTime);
  const killSwitch = value.killSwitch === true;
  return {
    symbol: /^[A-Z0-9]{5,20}$/.test(String(value.symbol || "").toUpperCase()) ? String(value.symbol).toUpperCase() : "BTCUSD",
    interval,
    mode: value.mode === "strict" ? "strict" : "trend",
    model,
    autoPaperEnabled: !killSwitch && value.autoPaperEnabled === true,
    killSwitch,
    direction: ["auto", "long", "short"].includes(value.direction) ? value.direction : "auto",
    positions: normalizedPositions(value.positions),
    riskPercent: Math.min(2, Math.max(0.1, Number(value.riskPercent) || 0.5)),
    dailyLossLimitPct: Math.min(10, Math.max(0.5, Number(value.dailyLossLimitPct) || 2)),
    currentSide: side,
    lastBarTime: Number.isFinite(lastBarTime) && lastBarTime > 0 ? Math.trunc(lastBarTime) : null,
    cooldownUntil: Number.isFinite(Number(value.cooldownUntil)) && Number(value.cooldownUntil) > 0
      ? Math.trunc(Number(value.cooldownUntil)) : 0,
  };
}

function normalizedPositions(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 100).map(row => {
    const side = String(row?.side || "").toLowerCase();
    const toTime = value => Number.isFinite(Number(value)) ? Number(value) : Date.parse(value);
    const contextNumber = value => value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value);
    const openedAt = toTime(row?.openedAt);
    const signalAt = toTime(row?.signalAt);
    const entry = Number(row?.entry), stop = Number(row?.stop), target = Number(row?.target);
    const initialStop = Number(row?.initialStop) || stop;
    const risk = Number(row?.initialRisk) || Number(row?.risk) || Math.abs(entry - initialStop);
    const stopAtrMultiple = Number(row?.stopAtrMultiple) || DEFAULT_MODEL.stopAtrMultiple;
    const atrAtEntry = Number(row?.atrAtEntry) || risk / stopAtrMultiple;
    const bestPrice = Number(row?.bestPrice) || entry;
    const riskPercentAtEntry = Math.min(2, Math.max(0.1, Number(row?.riskPercentAtEntry) || 0.5));
    if (!["long", "short"].includes(side) || ![openedAt, entry, stop, target, risk].every(Number.isFinite)
      || entry <= 0 || stop <= 0 || target <= 0 || risk <= 0) return null;
    return {
      side, signalAt: Number.isFinite(signalAt) ? signalAt : openedAt, openedAt,
      entry, stop, target, risk, initialStop, initialRisk: risk, atrAtEntry, stopAtrMultiple, bestPrice,
      riskPercentAtEntry,
      marketContext: row?.marketContext && typeof row.marketContext === "object" ? {
        interval: String(row.marketContext.interval || "").slice(0, 4),
        volatilityAtrPct: contextNumber(row.marketContext.volatilityAtrPct),
        trendStrength: contextNumber(row.marketContext.trendStrength),
        bias: ["bullish", "bearish"].includes(row.marketContext.bias) ? row.marketContext.bias : "neutral",
      } : null,
      stopStage: ["INITIAL", "BREAK EVEN", "TRAILING"].includes(row?.stopStage) ? row.stopStage : "INITIAL",
      source: "browser", automatic: row?.automatic === true, sourceId: String(row?.sourceId || "").slice(0, 120),
    };
  }).filter(Boolean);
}

function journalIsoTime(value) {
  if (value === null || value === undefined || value === "") return "";
  const numeric = Number(value), time = Number.isFinite(numeric) ? numeric : Date.parse(value);
  return Number.isFinite(time) && time > 0 ? new Date(time).toISOString() : "";
}

function normalizedJournalTrade(row) {
  const id = String(row?.id || row?.sourceId || "").slice(0, 120);
  const symbol = String(row?.symbol || "").toUpperCase();
  const interval = String(row?.interval || "");
  const side = String(row?.side || "").toUpperCase();
  const status = String(row?.status || "").toUpperCase();
  const entry = Number(row?.entry), stop = Number(row?.initialStop ?? row?.stop);
  const target = Number(row?.target), risk = Number(row?.initialRisk ?? row?.risk) || Math.abs(entry - stop);
  const openedAt = journalIsoTime(row?.openedAt), closedAt = journalIsoTime(row?.closedAt) || null;
  const updatedAt = journalIsoTime(row?.updatedAt) || closedAt || openedAt;
  const optionalNumber = value => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
  if (!id || !/^[A-Z0-9]{5,20}$/.test(symbol) || !ALLOWED_INTERVALS.has(interval)
    || !["LONG", "SHORT"].includes(side) || !["OPEN", "CLOSED"].includes(status)
    || ![entry, stop, target, risk].every(Number.isFinite) || [entry, stop, target, risk].some(value => value <= 0)
    || !openedAt || !updatedAt || status === "CLOSED" && (!closedAt || !Number.isFinite(Number(row?.exit)))) return null;
  const context = row?.marketContext && typeof row.marketContext === "object" ? {
    interval: String(row.marketContext.interval || "").slice(0, 4),
    volatilityAtrPct: optionalNumber(row.marketContext.volatilityAtrPct),
    trendStrength: optionalNumber(row.marketContext.trendStrength),
    bias: ["bullish", "bearish"].includes(row.marketContext.bias) ? row.marketContext.bias : "neutral",
  } : null;
  const source = row?.quoteSource && typeof row.quoteSource === "object" ? {
    provider: String(row.quoteSource.provider || "").slice(0, 40),
    symbol: String(row.quoteSource.symbol || "").slice(0, 40),
  } : null;
  return {
    id, symbol, description: String(row.description || symbol).slice(0, 120),
    assetClass: ["Crypto", "Forex"].includes(row.assetClass) ? row.assetClass : "Crypto", quoteSource: source,
    side, entry, stop, initialStop: stop, target, risk, initialRisk: risk,
    atrAtEntry: optionalNumber(row.atrAtEntry), stopAtrMultiple: optionalNumber(row.stopAtrMultiple),
    bestPrice: optionalNumber(row.bestPrice) || entry,
    stopStage: ["INITIAL", "BREAK EVEN", "TRAILING"].includes(row.stopStage) ? row.stopStage : "INITIAL",
    interval, signalId: String(row.signalId || "").slice(0, 180), signalType: String(row.signalType || "").slice(0, 100),
    automatic: row.automatic === true, marketContext: context,
    learningKey: String(row.learningKey || "").slice(0, 200),
    learningParams: validModel(row.learningParams) ? row.learningParams : null,
    accountSizeAtEntry: optionalNumber(row.accountSizeAtEntry), riskPercentAtEntry: optionalNumber(row.riskPercentAtEntry),
    riskAmount: optionalNumber(row.riskAmount), sizeUnits: optionalNumber(row.sizeUnits),
    openedAt, status, exit: optionalNumber(row.exit), closedAt,
    pnlR: optionalNumber(row.pnlR), pnlPct: optionalNumber(row.pnlPct),
    exitReason: String(row.exitReason || "").slice(0, 60), updatedAt,
  };
}

function journalTradeFromPosition(position, row) {
  if (!position || position.source !== "worker") return null;
  const id = positionSourceId(position, row.symbol, row.interval);
  return normalizedJournalTrade({
    id, symbol: row.symbol, interval: row.interval, side: position.side,
    entry: position.entry, stop: position.initialStop ?? position.stop, target: position.target,
    risk: position.initialRisk ?? position.risk, initialRisk: position.initialRisk ?? position.risk,
    atrAtEntry: position.atrAtEntry, stopAtrMultiple: position.stopAtrMultiple, bestPrice: position.bestPrice,
    stopStage: position.stopStage, openedAt: position.openedAt, status: "OPEN", automatic: true,
    marketContext: position.marketContext, riskPercentAtEntry: position.riskPercentAtEntry,
    signalType: "background automatic paper", updatedAt: new Date().toISOString(),
  });
}

function journalTradeFromEvent(event, position = null) {
  if (!["ENTRY", "TAKE_PROFIT", "STOP_LOSS", "KILL_SWITCH"].includes(event?.type)) return null;
  const closed = event.type !== "ENTRY", source = position || {};
  return normalizedJournalTrade({
    id: event.sourceId, symbol: event.symbol, interval: event.interval, side: event.side,
    entry: event.entry ?? source.entry, stop: event.initialStop ?? event.stop ?? source.initialStop ?? source.stop,
    target: event.target ?? source.target, risk: event.initialRisk ?? event.risk ?? source.initialRisk ?? source.risk,
    initialRisk: event.initialRisk ?? event.risk ?? source.initialRisk ?? source.risk,
    atrAtEntry: event.atrAtEntry ?? source.atrAtEntry, stopAtrMultiple: event.stopAtrMultiple ?? source.stopAtrMultiple,
    bestPrice: event.bestPrice ?? source.bestPrice, stopStage: event.stopStage ?? source.stopStage,
    openedAt: event.openedAt ?? source.openedAt ?? event.time, status: closed ? "CLOSED" : "OPEN",
    automatic: true, marketContext: event.marketContext ?? source.marketContext,
    riskPercentAtEntry: event.riskPercentAtEntry ?? source.riskPercentAtEntry,
    exit: event.exit, closedAt: closed ? event.time : null, pnlR: event.pnlR, pnlPct: event.pnlPct,
    exitReason: event.type === "TAKE_PROFIT" ? "TAKE PROFIT" : event.type === "STOP_LOSS"
      ? STOP_EXIT_REASONS.has(event.exitReason) ? event.exitReason : "STOP LOSS" : event.type,
    updatedAt: event.time,
    signalId: `${event.symbol}:${event.interval}:${event.signalAt}:${String(event.side || "").toLowerCase()}`,
    signalType: "background automatic paper",
  });
}

async function persistJournalTrades(env, journalId, trades) {
  const normalized = trades.map(normalizedJournalTrade).filter(Boolean);
  if (!normalized.length) return 0;
  const now = new Date().toISOString();
  const statements = normalized.map(trade => env.DB.prepare(
    "INSERT INTO paper_trades (journal_id, trade_id, symbol, interval, status, automatic, opened_at, updated_at, trade_json) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) " +
    "ON CONFLICT(journal_id, trade_id) DO UPDATE SET symbol=excluded.symbol, interval=excluded.interval, " +
    "status=excluded.status, automatic=excluded.automatic, opened_at=excluded.opened_at, updated_at=excluded.updated_at, trade_json=excluded.trade_json " +
    "WHERE excluded.updated_at >= paper_trades.updated_at",
  ).bind(journalId, trade.id, trade.symbol, trade.interval, trade.status, Number(trade.automatic), trade.openedAt, trade.updatedAt || now, JSON.stringify(trade)));
  await env.DB.batch(statements);
  return normalized.length;
}

function validJournalToken(value) {
  return typeof value === "string" && JOURNAL_TOKEN_PATTERN.test(value);
}

async function resolveJournalId(value) {
  return validJournalToken(value?.journalToken) ? hashId(value.journalToken) : "";
}

// Bound requests before JSON parsing; do not trust Content-Length alone.
async function readJsonBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") || "")) {
    return { error: "json_required", status: 415 };
  }
  if (Number(request.headers.get("Content-Length")) > MAX_REQUEST_BYTES) return { error: "body_too_large", status: 413 };
  if (!request.body) return { error: "json_invalid", status: 400 };
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REQUEST_BYTES) {
        await reader.cancel().catch(() => {});
        return { error: "body_too_large", status: 413 };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "json_invalid", status: 400 };
    return { value };
  } catch { return { error: "json_invalid", status: 400 }; }
  finally { reader.releaseLock(); }
}

function intervalMs(interval) {
  const match = /^(\d+)(m|h|d)$/.exec(interval || "");
  if (!match) return 0;
  return Number(match[1]) * ({ m: 60_000, h: 3_600_000, d: 86_400_000 })[match[2]];
}

export function replayAlertEvents(replay, row, duration = intervalMs(row.interval), blockedSignalTimes = []) {
  const cursor = row.last_bar_time === null || row.last_bar_time === undefined ? Number.NaN : Number(row.last_bar_time);
  if (!replay || replay.status !== "ready" || !Number.isFinite(cursor) || duration <= 0) return [];
  const events = [];
  const blocked = new Set(blockedSignalTimes.map(Number));
  for (const signal of replay.signals || []) {
    if (signal.signalAt <= cursor || blocked.has(signal.signalAt)) continue;
    events.push({
      type: "SIGNAL", side: signal.side, cursorTime: signal.signalAt,
      symbol: row.symbol, interval: row.interval,
      time: signal.at, title: `${row.symbol} ${signal.side.toUpperCase()} fresh EMA signal`,
      body: `${row.interval} closed candle confirmed a fresh EMA crossover. Paper only; no order placed.`,
      tag: `aurelia-${row.symbol}-${row.interval}-signal-${signal.signalAt}`,
    });
  }
  for (const trade of replay.trades || []) {
    if (trade.source !== "browser" && trade.openedAt > cursor) events.push({
      type: "ENTRY", side: trade.side, cursorTime: trade.openedAt, time: trade.openedAt,
      symbol: row.symbol, interval: row.interval,
      title: `${row.symbol} ${trade.side.toUpperCase()} paper entry`,
      body: `${row.interval} paper entry at ${Number(trade.entry).toPrecision(8)}. No order placed.`,
      tag: `aurelia-${row.symbol}-${row.interval}-entry-${trade.signalAt}`,
      source: trade.source || "worker", sourceId: trade.sourceId || `worker:${row.symbol}:${row.interval}:${trade.signalAt}:${trade.side}`,
      signalAt: trade.signalAt, openedAt: trade.openedAt, entry: trade.entry,
      marketContext: trade.marketContext,
      stop: trade.initialStop ?? trade.stop, initialStop: trade.initialStop ?? trade.stop,
      initialRisk: trade.initialRisk ?? trade.risk, atrAtEntry: trade.atrAtEntry,
      stopAtrMultiple: trade.stopAtrMultiple, bestPrice: trade.bestPrice, stopStage: trade.stopStage,
    });
    if (trade.closedAt && trade.closedAt - duration > cursor) {
      const takeProfit = trade.exitReason === "TAKE PROFIT";
      const exitReason = takeProfit ? "TAKE PROFIT" : STOP_EXIT_REASONS.has(trade.exitReason) ? trade.exitReason : null;
      const type = takeProfit ? "TAKE_PROFIT" : exitReason ? "STOP_LOSS" : null;
      if (!type) continue;
      const pnl = Number.isFinite(trade.pnlPct) ? ` · ${trade.pnlPct > 0 ? "+" : ""}${trade.pnlPct.toFixed(2)}%` : "";
      events.push({
        type, side: trade.side, cursorTime: trade.closedAt - duration, time: trade.closedAt,
        symbol: row.symbol, interval: row.interval,
        title: `${row.symbol} ${exitReason.toLowerCase()}`,
        body: `${row.interval} ${exitReason.toLowerCase()} at ${Number(trade.exit).toPrecision(8)}${pnl}. Paper only; no order placed.`,
        tag: `aurelia-${row.symbol}-${row.interval}-${type.toLowerCase()}-${trade.signalAt}`,
        source: trade.source || "worker", sourceId: trade.sourceId || `worker:${row.symbol}:${row.interval}:${trade.signalAt}:${trade.side}`,
        signalAt: trade.signalAt, openedAt: trade.openedAt, entry: trade.entry, exitReason,
        marketContext: trade.marketContext,
        stop: trade.stop, initialStop: trade.initialStop ?? trade.stop, target: trade.target,
        initialRisk: trade.initialRisk ?? trade.risk, atrAtEntry: trade.atrAtEntry,
        stopAtrMultiple: trade.stopAtrMultiple, bestPrice: trade.bestPrice, stopStage: trade.stopStage,
        exit: trade.exit, pnlPct: trade.pnlPct, pnlR: trade.pnlR,
      });
    }
  }
  const order = { SIGNAL: 0, ENTRY: 1, TAKE_PROFIT: 2, STOP_LOSS: 2 };
  return events.sort((a, b) => a.time - b.time || order[a.type] - order[b.type]);
}

function parsePaperState(value) {
  try {
    const state = JSON.parse(value || "{}");
    return {
      positions: Array.isArray(state.positions) ? state.positions : [],
      pending: state.pending && typeof state.pending === "object" ? state.pending : null,
      cooldownUntil: Number.isFinite(Number(state.cooldownUntil)) ? Math.max(0, Number(state.cooldownUntil)) : 0,
      events: Array.isArray(state.events) ? state.events : [],
      killSwitch: state.killSwitch === true,
      riskPercent: Math.min(2, Math.max(0.1, Number(state.riskPercent) || 0.5)),
      dailyLossLimitPct: Math.min(10, Math.max(0.5, Number(state.dailyLossLimitPct) || 2)),
    };
  } catch { return { positions: [], pending: null, cooldownUntil: 0, events: [], killSwitch: false, riskPercent: 0.5, dailyLossLimitPct: 2 }; }
}

export function dailyPaperLossPaused(state, now = Date.now()) {
  const trades = (Array.isArray(state?.events) ? state.events : [])
    .filter(event => ["TAKE_PROFIT", "STOP_LOSS", "KILL_SWITCH"].includes(event?.type))
    .map(event => ({
      status: "CLOSED", closedAt: new Date(Number(event.time)).toISOString(), pnlR: Number(event.pnlR) || 0,
      riskPercentAtEntry: Number(event.riskPercentAtEntry) || Number(state?.riskPercent) || 0.5,
    }));
  return GRACEX.dailyLossGuard(trades, Number(state?.dailyLossLimitPct) || 2, now).paused;
}

function positionSourceId(position, symbol, interval) {
  return String(position.sourceId || `${position.source === "worker" ? "worker" : "browser"}:${symbol}:${interval}:${position.signalAt}:${position.side}`);
}

function flattenAtQuote(position, symbol, interval, quote, now = Date.now()) {
  if (!quoteIsFresh(quote)) return null;
  const side = position.side;
  const entry = Number(position.entry), risk = Number(position.initialRisk || position.risk);
  const exit = Number(side === "long" ? quote.bid || quote.mid : quote.ask || quote.mid);
  if (![entry, risk, exit].every(Number.isFinite) || entry <= 0 || risk <= 0 || exit <= 0) return null;
  const sourceId = positionSourceId(position, symbol, interval);
  const result = GRACEX.paperPnl({ ...position, side, entry, initialRisk: risk }, exit);
  return {
    type: "KILL_SWITCH", side, cursorTime: now, time: now, symbol, interval,
    title: `${symbol} paper position flattened`,
    body: "Robot paper position flattened at the latest fresh quote. No real order was placed.",
    tag: `aurelia-${symbol}-${interval}-kill_switch-${position.signalAt}`, source: "worker", sourceId,
    signalAt: position.signalAt, openedAt: position.openedAt, entry, stop: position.stop, target: position.target,
    initialStop: position.initialStop, initialRisk: risk,
    atrAtEntry: position.atrAtEntry, stopAtrMultiple: position.stopAtrMultiple,
    bestPrice: position.bestPrice, stopStage: position.stopStage, exit,
    ...result,
    riskPercentAtEntry: Number(position.riskPercentAtEntry) || 0.5,
  };
}

function jsonResponse(request, env, body, status = 200) {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Vary: "Origin" });
  const origin = request.headers.get("Origin");
  if (origin && origin === env.ALLOWED_ORIGIN) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
  }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

function validSubscription(subscription) {
  if (!subscription || typeof subscription.endpoint !== "string" || subscription.endpoint.length > 2048
    || typeof subscription.keys?.p256dh !== "string" || typeof subscription.keys?.auth !== "string") return false;
  try {
    const endpoint = new URL(subscription.endpoint);
    const host = endpoint.hostname.toLowerCase();
    const supportedHost = host === "fcm.googleapis.com" || host === "web.push.apple.com"
      || host === "push.services.mozilla.com" || host.endsWith(".push.services.mozilla.com")
      || host === "notify.windows.com" || host.endsWith(".notify.windows.com");
    return endpoint.protocol === "https:" && !endpoint.username && !endpoint.password && !endpoint.hash && supportedHost;
  } catch { return false; }
}

async function sendPush(subscription, payload, env) {
  const endpoint = new URL(subscription.endpoint);
  const privateJwk = JSON.parse(env.VAPID_PRIVATE_JWK);
  const audience = endpoint.origin;
  const token = await createVapidJwt(audience, privateJwk, env.VAPID_SUBJECT || "https://soniprifti.github.io/aurelia-gold-research/");
  const body = await encryptWebPushPayload(subscription, JSON.stringify(payload));
  return fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `vapid t=${token}, k=${env.VAPID_PUBLIC_KEY}`,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "3600",
    },
    body,
    signal: AbortSignal.timeout(12_000),
  });
}

async function persistSubscription(request, env, value) {
  const subscription = value.subscription;
  if (!validSubscription(subscription)) return jsonResponse(request, env, { error: "subscription_invalid" }, 400);
  const journalId = await resolveJournalId(value);
  if (!journalId) return jsonResponse(request, env, { error: "journal_token_invalid" }, 400);
  const config = normalizedConfig(value.config || {});
  const id = await hashId(subscription.endpoint);
  const existing = await env.DB.prepare("SELECT symbol, interval, mode, model_json, auto_paper_enabled, direction, paper_state_json, journal_id FROM push_subscriptions WHERE id = ?1")
    .bind(id).first();
  // Legacy/unbound rows require an independently verified recovery process.
  // Never bind an existing endpoint to an arbitrary new token.
  if (existing && existing.journal_id !== journalId) return jsonResponse(request, env, { error: "subscription_not_authorized" }, 403);
  const oldState = parsePaperState(existing?.paper_state_json);
  const marketChanged = existing && (existing.symbol !== config.symbol || existing.interval !== config.interval);
  const strategyChanged = existing && (existing.mode !== config.mode || existing.model_json !== JSON.stringify(config.model)
    || Number(existing.auto_paper_enabled) !== Number(config.autoPaperEnabled) || existing.direction !== config.direction);
  const browserSignals = new Set(config.positions.map(position => position.signalAt));
  let flattened = 0, remaining = 0;
  const killEvents = [];
  let positions;
  if (config.killSwitch) {
    const candidatesById = new Map();
    for (const position of oldState.positions) {
      if (position.source === "worker" || position.automatic === true) {
        const sourceId = positionSourceId(position, existing?.symbol || config.symbol, existing?.interval || config.interval);
        candidatesById.set(sourceId, { ...position, sourceId });
      }
    }
    for (const position of config.positions) {
      if (position.automatic) {
        const sourceId = positionSourceId(position, config.symbol, config.interval);
        candidatesById.set(sourceId, { ...position, sourceId });
      }
    }
    const candidates = [...candidatesById.values()];
    const quote = await fetchLatestQuote(config.symbol).catch(() => null);
    positions = [];
    for (const position of candidates) {
      const event = flattenAtQuote(position, config.symbol, existing?.interval || config.interval, quote);
      if (!event) { positions.push(position); remaining++; continue; }
      killEvents.push(event);
      flattened++;
    }
    const candidateIds = new Set(candidates.map(position => position.sourceId));
    positions.push(...config.positions.filter(position => !position.automatic && !candidateIds.has(position.sourceId)));
  } else {
    positions = [
      ...(!marketChanged ? oldState.positions.filter(position => position.source !== "browser"
        && !(position.source === "worker" && browserSignals.has(position.signalAt))) : []),
      ...config.positions,
    ];
  }
  const paperState = JSON.stringify({
    positions, pending: config.killSwitch || marketChanged || strategyChanged ? null : oldState.pending,
    cooldownUntil: Math.max(marketChanged ? 0 : oldState.cooldownUntil, config.cooldownUntil),
    events: [...oldState.events, ...killEvents].slice(-100), killSwitch: config.killSwitch,
    riskPercent: config.riskPercent, dailyLossLimitPct: config.dailyLossLimitPct,
  });
  const writeResult = await env.DB.prepare(
    "INSERT INTO push_subscriptions (id, subscription_json, symbol, interval, mode, model_json, auto_paper_enabled, direction, " +
    "last_side, last_bar_time, paper_state_json, updated_at, journal_id) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13) " +
    "ON CONFLICT(id) DO UPDATE SET subscription_json=excluded.subscription_json, symbol=excluded.symbol, " +
    "interval=excluded.interval, mode=excluded.mode, model_json=excluded.model_json, last_side=excluded.last_side, " +
    "auto_paper_enabled=excluded.auto_paper_enabled, direction=excluded.direction, " +
    "last_bar_time=CASE WHEN push_subscriptions.symbol != excluded.symbol OR push_subscriptions.interval != excluded.interval " +
    "OR push_subscriptions.mode != excluded.mode OR push_subscriptions.model_json != excluded.model_json " +
    "OR push_subscriptions.auto_paper_enabled != excluded.auto_paper_enabled OR push_subscriptions.direction != excluded.direction " +
    "THEN excluded.last_bar_time ELSE COALESCE(push_subscriptions.last_bar_time, excluded.last_bar_time) END, " +
    "paper_state_json=excluded.paper_state_json, updated_at=excluded.updated_at " +
    "WHERE push_subscriptions.journal_id = excluded.journal_id",
  ).bind(id, JSON.stringify(subscription), config.symbol, config.interval, config.mode, JSON.stringify(config.model),
    Number(config.autoPaperEnabled), config.direction, config.currentSide, config.lastBarTime,
    paperState, new Date().toISOString(), journalId).run();
  if (writeResult?.meta?.changes !== 1) return jsonResponse(request, env, { error: "subscription_not_authorized" }, 403);
  await persistJournalTrades(env, journalId, [
    ...positions.map(position => journalTradeFromPosition(position, config)).filter(Boolean),
    ...killEvents.map(event => journalTradeFromEvent(event)).filter(Boolean),
  ]);
  return jsonResponse(request, env, { ok: true, flattened, remaining });
}

async function removeSubscription(request, env, value) {
  if (!validSubscription(value.subscription)) return jsonResponse(request, env, { error: "subscription_invalid" }, 400);
  const journalId = await resolveJournalId(value);
  if (!journalId) return jsonResponse(request, env, { error: "journal_token_invalid" }, 400);
  const result = await env.DB.prepare("DELETE FROM push_subscriptions WHERE id = ?1 AND journal_id = ?2").bind(await hashId(value.subscription.endpoint), journalId).run();
  if (result?.meta?.changes !== 1) return jsonResponse(request, env, { error: "subscription_not_authorized" }, 403);
  return jsonResponse(request, env, { ok: true });
}

async function persistJournalChanges(request, env, value) {
  const journalId = await resolveJournalId(value);
  if (!journalId) return jsonResponse(request, env, { error: "journal_token_invalid" }, 400);
  if (value.clear === true) {
    await env.DB.prepare("DELETE FROM paper_trades WHERE journal_id = ?1").bind(journalId).run();
    return jsonResponse(request, env, { ok: true, saved: 0, cleared: true });
  }
  if (!Array.isArray(value.trades) || value.trades.length > 100) return jsonResponse(request, env, { error: "journal_batch_invalid" }, 400);
  const trades = value.trades.map(normalizedJournalTrade);
  if (trades.some(trade => !trade)) return jsonResponse(request, env, { error: "journal_trade_invalid" }, 400);
  const saved = await persistJournalTrades(env, journalId, trades);
  return jsonResponse(request, env, { ok: true, saved });
}

async function fetchBars(symbol, interval) {
  const url = new URL(`https://biquote.io/api/${encodeURIComponent(symbol)}/ohlc`);
  url.search = new URLSearchParams({ interval, limit: "1000" });
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`market_feed_http_${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data.bars)) throw new Error("market_feed_invalid");
  return data.bars;
}

async function fetchLatestQuote(symbol) {
  const url = new URL("https://biquote.io/api/latest");
  url.searchParams.append("symbols", symbol);
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`market_quote_http_${response.status}`);
  const data = await response.json();
  return data[symbol] || null;
}

function cachedBars(cache, symbol, interval) {
  const key = `${symbol}:${interval}`;
  if (!cache.has(key)) cache.set(key, fetchBars(symbol, interval));
  return cache.get(key);
}

function quoteIsFresh(quote) {
  return GRACEX.quoteIsFresh(quote);
}

export function unifiedSignalSide(rows, mode = "trend", selectedInterval = "5m") {
  const selected = rows?.find(row => row.interval === selectedInterval);
  return GRACEX.combineTimeframes(rows, {
    mode, selectedInterval,
    analysis: { signalSide: selected?.signalSide, watchSide: selected?.watchSide },
    quoteFresh: true,
  }).side;
}

export function canRunAutomaticEntry({ enabled, direction, killSwitch = false, dailyLossPaused = false, oneBar, quoteFresh, consensusSide, candidateSide, pendingSide }) {
  const allowedSide = ["long", "short"].includes(consensusSide)
    && (pendingSide ? pendingSide === consensusSide : candidateSide === consensusSide);
  return allowedSide && GRACEX.canEnter({
    enabled: enabled === true && killSwitch !== true, direction, signalSide: consensusSide,
    barTime: oneBar === true ? Date.now() : Number.NaN, quoteFresh, dailyLossPaused,
  });
}

function closedBarRows(rows, interval, now = Date.now()) {
  const duration = intervalMs(interval);
  return (Array.isArray(rows) ? rows : []).filter(row => row && row.isOpen !== true).map(row => {
    const value = row.openTime ?? row.time;
    const time = typeof value === "number" ? value : Date.parse(value);
    return { time, high: Number(row.high), low: Number(row.low), close: Number(row.close), closeTime: time + duration };
  }).filter(row => [row.time, row.high, row.low, row.close, row.closeTime].every(Number.isFinite)
    && row.closeTime <= now && row.high >= row.low && row.close > 0)
    .sort((a, b) => a.time - b.time);
}

async function unifiedSnapshot(symbol, mode, selectedInterval, model, barCache) {
  const rows = await Promise.all(SCAN_INTERVALS.map(async interval => {
    const higherInterval = HIGHER_INTERVAL[interval];
    try {
      const [base, higher] = await Promise.all([
        cachedBars(barCache, symbol, interval), cachedBars(barCache, symbol, higherInterval),
      ]);
      const intervalModel = GRACEX.modelFor(interval, interval === selectedInterval ? model : TIMEFRAME_PROFILES[interval]);
      const setup = GRACEX.inspect(base, higher, intervalModel, interval, higherInterval);
      const bars = closedBarRows(base, interval);
      const last = bars.at(-1);
      const fresh = Boolean(last && Date.now() - last.closeTime <= 2 * intervalMs(interval));
      return {
        interval, status: setup && fresh ? "ready" : "insufficient", setup, base,
        watchSide: setup?.watchSide || "none", signalSide: setup?.signalSide || "none",
        biasSide: setup?.bias === "bullish" ? "long" : setup?.bias === "bearish" ? "short" : "none",
        qualityPassed: setup?.quality?.passed === true,
      };
    } catch {
      return { interval, status: "error", setup: null, base: [], watchSide: "none", signalSide: "none", biasSide: "none", qualityPassed: false };
    }
  }));
  const selected = rows.find(row => row.interval === selectedInterval);
  const bars = closedBarRows(selected?.base, selectedInterval);
  const last = bars.at(-1), previous = bars.at(-2);
  const candidateSide = mode === "strict" ? selected?.setup?.signalSide
    : selected?.setup?.watchSide === "long" && last?.close > previous?.high ? "long"
      : selected?.setup?.watchSide === "short" && last?.close < previous?.low ? "short" : "none";
  return {
    side: unifiedSignalSide(rows, mode, selectedInterval), candidateSide,
    lastBarTime: selected?.setup?.lastClosedBar?.time ?? null,
  };
}

async function updateSubscription(env, row, side, barTime, paperState, journalTrades = []) {
  await env.DB.prepare("UPDATE push_subscriptions SET last_side = ?2, last_bar_time = ?3, paper_state_json = ?4, updated_at = ?5 WHERE id = ?1")
    .bind(row.id, side, barTime, JSON.stringify(paperState), new Date().toISOString()).run();
  await persistJournalTrades(env, row.journal_id || row.id, journalTrades);
}

async function monitorGroup(env, rows, barCache, quoteCache) {
  const first = rows[0], interval = first.interval, higherInterval = HIGHER_INTERVAL[interval];
  const [base, higher] = await Promise.all([
    cachedBars(barCache, first.symbol, interval), cachedBars(barCache, first.symbol, higherInterval),
  ]);
  const model = JSON.parse(first.model_json);
   const intervalModel = GRACEX.modelFor(interval, model);
   const readout = GRACEX.inspect(base, higher, intervalModel, interval, higherInterval);
  if (!readout) return;
  const barTime = readout.lastClosedBar.time;
  const autoRows = rows.filter(row => Number(row.auto_paper_enabled) === 1 && row.direction === "auto");
  const snapshotPromise = autoRows.length
    ? unifiedSnapshot(first.symbol, first.mode, interval, model, barCache) : null;

  for (const row of rows) {
    const config = JSON.parse(row.model_json);
     const latest = GRACEX.inspect(base, higher, config, interval, higherInterval);
    if (!latest) continue;
    const side = row.mode === "trend" ? latest.watchSide : latest.signalSide;
    const isNewBar = Number.isFinite(Number(barTime)) && Number(barTime) > Number(row.last_bar_time || 0);
    const isSignal = isNewBar && (row.mode === "strict"
      ? ["long", "short"].includes(side)
      : ["long", "short"].includes(side) && side !== row.last_side);

    const state = parsePaperState(row.paper_state_json);
    const hasCursor = row.last_bar_time !== null && row.last_bar_time !== undefined && Number.isFinite(Number(row.last_bar_time));
    const cursor = hasCursor ? Number(row.last_bar_time) : Number.NaN;
    let nextState = { ...state, pending: hasCursor ? state.pending : null };
    let alerts = [];
    const quoteForSymbol = async () => {
      let promise = quoteCache.get(row.symbol);
      if (!promise) {
        promise = fetchLatestQuote(row.symbol).catch(() => null);
        quoteCache.set(row.symbol, promise);
      }
      return promise;
    };
    if (hasCursor && Number(barTime) > cursor) {
      const snapshot = snapshotPromise ? await snapshotPromise : { side: "none", candidateSide: "none" };
      const oneBar = Number(barTime) - cursor === intervalMs(interval);
      const quote = await quoteForSymbol();
      const allowEntries = canRunAutomaticEntry({
        enabled: Number(row.auto_paper_enabled) === 1, direction: row.direction,
        killSwitch: state.killSwitch, dailyLossPaused: dailyPaperLossPaused(state),
        oneBar, quoteFresh: quoteIsFresh(quote),
        consensusSide: snapshot.side, candidateSide: snapshot.candidateSide,
        pendingSide: state.pending?.side,
      });
      const browserPositions = state.positions.filter(position => position.source === "browser");
       const replay = GRACEX.replay(base, higher, {
        interval, higherInterval, signalMode: row.mode, model: config,
        fromTime: cursor,
        initialPositions: state.positions,
        initialPending: allowEntries ? state.pending : null,
        cooldownUntil: state.cooldownUntil,
        blockedSignalTimes: browserPositions.map(position => position.signalAt),
        allowEntries, maxOpenPositions: 1,
      });
      if (replay.status === "ready") {
        alerts = replayAlertEvents(replay, row, intervalMs(interval), browserPositions.map(position => position.signalAt));
        const previousPosition = position => state.positions.find(old => old.sourceId === position.sourceId
          || old.signalAt === position.signalAt && old.side === position.side);
        nextState = {
          positions: replay.openPositions.map(position => ({
            ...position,
            sourceId: positionSourceId(position, row.symbol, row.interval),
            automatic: position.source === "worker" || previousPosition(position)?.automatic === true,
            riskPercentAtEntry: previousPosition(position)?.riskPercentAtEntry || state.riskPercent,
          })),
          pending: replay.pending, cooldownUntil: replay.cooldownUntil, events: [...state.events, ...alerts].slice(-100),
          killSwitch: state.killSwitch, riskPercent: state.riskPercent, dailyLossLimitPct: state.dailyLossLimitPct,
        };
        for (const event of alerts) {
          const position = state.positions.find(old => old.sourceId === event.sourceId
            || old.signalAt === event.signalAt && old.side === event.side);
          event.riskPercentAtEntry = position?.riskPercentAtEntry || state.riskPercent;
        }
      }
    }

    if (nextState.killSwitch) {
      const quote = await quoteForSymbol();
      const kept = [];
      const flattened = [];
      for (const position of nextState.positions) {
        if (position.source !== "worker" && position.automatic !== true) { kept.push(position); continue; }
        const event = flattenAtQuote(position, row.symbol, row.interval, quote);
        if (event) flattened.push(event);
        else kept.push(position);
      }
      nextState.positions = kept;
      nextState.pending = null;
      nextState.events = [...nextState.events, ...flattened].slice(-100);
      alerts.push(...flattened);
    }

    const pushed = [];
    if (isSignal && row.mode === "trend") {
      const bullish = side === "long", level = bullish ? latest.lastClosedBar.high : latest.lastClosedBar.low;
      pushed.push({
        title: `${row.symbol} ${side.toUpperCase()} trend watch`,
        body: `${row.interval} candle closed. ${latest.confluence.aligned}/${latest.confluence.selected} selected confirmations align. Wait for a candle close ${bullish ? "above" : "below"} ${Number(level).toPrecision(8)}. Paper only; no order placed.`,
        tag: `aurelia-${row.symbol}-${row.interval}-trend-watch-${barTime}`,
        url: env.SITE_URL || "https://soniprifti.github.io/aurelia-gold-research/",
      });
    }
    for (const event of alerts) pushed.push({
      ...event, url: env.SITE_URL || "https://soniprifti.github.io/aurelia-gold-research/",
    });
    const journalTrades = [
      ...nextState.positions.map(position => journalTradeFromPosition(position, row)).filter(Boolean),
      ...alerts.map(event => journalTradeFromEvent(event,
        nextState.positions.find(position => positionSourceId(position, row.symbol, row.interval) === event.sourceId))).filter(Boolean),
    ];
    await updateSubscription(env, row, side, barTime, nextState, journalTrades);
    let removed = false;
    for (const payload of pushed) {
      try {
        const result = await sendPush(JSON.parse(row.subscription_json), payload, env);
        if (result.status === 404 || result.status === 410) {
          await env.DB.prepare("DELETE FROM push_subscriptions WHERE id = ?1").bind(row.id).run();
          removed = true;
          break;
        }
        if (!result.ok) throw new Error(`push_endpoint_http_${result.status}`);
      } catch (error) {
        console.error("push_delivery_failed", row.id, error instanceof Error ? error.message : "unknown");
        break;
      }
    }
  }
}

async function runPushMonitor(env) {
  if (!env.DB || !env.VAPID_PRIVATE_JWK || !env.VAPID_PUBLIC_KEY) return;
  const { results = [] } = await env.DB.prepare("SELECT * FROM push_subscriptions ORDER BY updated_at DESC LIMIT 200").all();
  const groups = new Map();
  for (const row of results) {
    const key = `${row.symbol}:${row.interval}:${row.mode}:${row.model_json}:${row.auto_paper_enabled}:${row.direction}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const barCache = new Map(), quoteCache = new Map();
  await Promise.all([...groups.values()].map(rows => monitorGroup(env, rows, barCache, quoteCache).catch(error => {
    console.error("push_monitor_group_failed", rows[0]?.symbol, rows[0]?.interval, error instanceof Error ? error.message : "unknown");
  })));
}

export default {
  async scheduled(_event, env, context) {
    context.waitUntil(runPushMonitor(env));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    if (origin !== env.ALLOWED_ORIGIN) return jsonResponse(request, env, { error: "origin_not_allowed" }, 403);
    if (request.method === "OPTIONS") return jsonResponse(request, env, {}, 204);
    try {
      if (request.method === "GET" && url.pathname === "/push/config") {
        if (!env.VAPID_PUBLIC_KEY) return jsonResponse(request, env, { error: "push_not_configured" }, 503);
        return jsonResponse(request, env, { publicKey: env.VAPID_PUBLIC_KEY });
      }
      let value;
      if (request.method === "POST" && ["/push/subscribe", "/push/unsubscribe", "/push/journal", "/push/state"].includes(url.pathname)) {
        const parsed = await readJsonBody(request);
        if (parsed.error) return jsonResponse(request, env, { error: parsed.error }, parsed.status);
        value = parsed.value;
      }
      if (request.method === "POST" && url.pathname === "/push/subscribe") return await persistSubscription(request, env, value);
      if (request.method === "POST" && url.pathname === "/push/unsubscribe") return await removeSubscription(request, env, value);
      if (request.method === "POST" && url.pathname === "/push/journal") return await persistJournalChanges(request, env, value);
      if (request.method === "POST" && url.pathname === "/push/state") {
        const journalId = await resolveJournalId(value);
        if (!journalId) return jsonResponse(request, env, { error: "journal_token_invalid" }, 400);
        const subscriptionId = validSubscription(value.subscription) ? await hashId(value.subscription.endpoint) : "";
        const since = typeof value.since === "string" && Number.isFinite(Date.parse(value.since))
          ? new Date(Date.parse(value.since)).toISOString() : "";
        const journalQuery = since
          ? env.DB.prepare("SELECT trade_json, updated_at FROM paper_trades WHERE journal_id = ?1 AND updated_at >= ?2 ORDER BY updated_at ASC LIMIT 5000").bind(journalId, since)
          : env.DB.prepare("SELECT trade_json, updated_at FROM paper_trades WHERE journal_id = ?1 ORDER BY opened_at ASC LIMIT 5000").bind(journalId);
        const [row, journalRows] = await Promise.all([
          subscriptionId
            ? env.DB.prepare("SELECT paper_state_json FROM push_subscriptions WHERE id = ?1 AND journal_id = ?2").bind(subscriptionId, journalId).first()
            : Promise.resolve(null),
          journalQuery.all(),
        ]);
        const journal = (journalRows.results || []).flatMap(result => {
          try { return [JSON.parse(result.trade_json)]; } catch { return []; }
        });
        const journalCursor = (journalRows.results || []).reduce((cursor, result) =>
          result.updated_at > cursor ? result.updated_at : cursor, since);
        return jsonResponse(request, env, { events: parsePaperState(row?.paper_state_json).events, journal, journalCursor });
      }
      return jsonResponse(request, env, { error: "not_found" }, 404);
    } catch (error) {
      console.error("push_request_failed");
      return jsonResponse(request, env, { error: "push_request_failed" }, 500);
    }
  },
};

export { createVapidJwt, encryptWebPushPayload, normalizedConfig, runPushMonitor };
