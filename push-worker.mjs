import { DEFAULT_MODEL, inspectLatestSetup, validModel } from "./adaptive-learner.mjs";

const ALLOWED_INTERVALS = new Set(["1m", "5m", "15m", "1h", "4h"]);
const HIGHER_INTERVAL = Object.freeze({ "1m": "5m", "5m": "15m", "15m": "1h", "1h": "4h", "4h": "1d" });
const encoder = new TextEncoder();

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
  const model = validModel(value.model) ? value.model : DEFAULT_MODEL;
  const side = ["long", "short"].includes(value.currentSide) ? value.currentSide : "none";
  const lastBarTime = Number(value.lastBarTime);
  return {
    symbol: /^[A-Z0-9]{5,20}$/.test(String(value.symbol || "").toUpperCase()) ? String(value.symbol).toUpperCase() : "BTCUSD",
    interval,
    mode: value.mode === "strict" ? "strict" : "trend",
    model,
    currentSide: side,
    lastBarTime: Number.isFinite(lastBarTime) && lastBarTime > 0 ? Math.trunc(lastBarTime) : null,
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

async function persistSubscription(request, env) {
  const value = await request.json();
  const subscription = value.subscription;
  if (!validSubscription(subscription)) return jsonResponse(request, env, { error: "subscription_invalid" }, 400);
  const config = normalizedConfig(value.config);
  const id = await hashId(subscription.endpoint);
  await env.DB.prepare(
    "INSERT INTO push_subscriptions (id, subscription_json, symbol, interval, mode, model_json, last_side, last_bar_time, updated_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) " +
    "ON CONFLICT(id) DO UPDATE SET subscription_json=excluded.subscription_json, symbol=excluded.symbol, " +
    "interval=excluded.interval, mode=excluded.mode, model_json=excluded.model_json, last_side=excluded.last_side, " +
    "last_bar_time=excluded.last_bar_time, updated_at=excluded.updated_at",
  ).bind(id, JSON.stringify(subscription), config.symbol, config.interval, config.mode, JSON.stringify(config.model),
    config.currentSide, config.lastBarTime, new Date().toISOString()).run();
  return jsonResponse(request, env, { ok: true });
}

async function removeSubscription(request, env) {
  const value = await request.json();
  if (!validSubscription(value.subscription)) return jsonResponse(request, env, { error: "subscription_invalid" }, 400);
  await env.DB.prepare("DELETE FROM push_subscriptions WHERE id = ?1").bind(await hashId(value.subscription.endpoint)).run();
  return jsonResponse(request, env, { ok: true });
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

async function updateSubscription(env, row, side, barTime) {
  await env.DB.prepare("UPDATE push_subscriptions SET last_side = ?2, last_bar_time = ?3, updated_at = ?4 WHERE id = ?1")
    .bind(row.id, side, barTime, new Date().toISOString()).run();
}

async function monitorGroup(env, rows) {
  const first = rows[0], interval = first.interval, higherInterval = HIGHER_INTERVAL[interval];
  const [base, higher] = await Promise.all([fetchBars(first.symbol, interval), fetchBars(first.symbol, higherInterval)]);
  const model = JSON.parse(first.model_json);
  const readout = inspectLatestSetup(base, higher, model, interval, higherInterval);
  if (!readout) return;
  const barTime = readout.lastClosedBar.time;

  for (const row of rows) {
    const config = JSON.parse(row.model_json);
    const latest = inspectLatestSetup(base, higher, config, interval, higherInterval);
    if (!latest) continue;
    const side = row.mode === "trend" ? latest.watchSide : latest.signalSide;
    const isNewBar = Number.isFinite(Number(barTime)) && Number(barTime) > Number(row.last_bar_time || 0);
    const isSignal = isNewBar && (row.mode === "strict"
      ? ["long", "short"].includes(side)
      : ["long", "short"].includes(side) && side !== row.last_side);
    if (!isSignal) {
      await updateSubscription(env, row, side, barTime);
      continue;
    }

    const bullish = side === "long";
    const level = bullish ? latest.lastClosedBar.high : latest.lastClosedBar.low;
    const payload = {
      title: `${row.symbol} ${side.toUpperCase()} ${row.mode === "trend" ? "trend watch" : "fresh EMA cross"}`,
      body: `${row.interval} candle closed. ${latest.confluence.aligned}/${latest.confluence.selected} selected confirmations align. Wait for a candle close ${bullish ? "above" : "below"} ${Number(level).toPrecision(8)}. Paper only; no order placed.`,
      tag: `aurelia-${row.symbol}-${row.interval}-${row.mode === "trend" ? "trend-watch" : "fresh-ema-cross"}-${barTime}`,
      url: env.SITE_URL || "https://soniprifti.github.io/aurelia-gold-research/",
    };
    try {
      const result = await sendPush(JSON.parse(row.subscription_json), payload, env);
      if (result.status === 404 || result.status === 410) {
        await env.DB.prepare("DELETE FROM push_subscriptions WHERE id = ?1").bind(row.id).run();
      } else if (result.ok) await updateSubscription(env, row, side, barTime);
      else throw new Error(`push_endpoint_http_${result.status}`);
    } catch (error) {
      console.error("push_delivery_failed", row.id, error instanceof Error ? error.message : "unknown");
    }
  }
}

async function runPushMonitor(env) {
  if (!env.DB || !env.VAPID_PRIVATE_JWK || !env.VAPID_PUBLIC_KEY) return;
  const { results = [] } = await env.DB.prepare("SELECT * FROM push_subscriptions ORDER BY updated_at DESC LIMIT 200").all();
  const groups = new Map();
  for (const row of results) {
    const key = `${row.symbol}:${row.interval}:${row.model_json}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  await Promise.all([...groups.values()].map(rows => monitorGroup(env, rows).catch(error => {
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
      if (request.method === "POST" && url.pathname === "/push/subscribe") return await persistSubscription(request, env);
      if (request.method === "POST" && url.pathname === "/push/unsubscribe") return await removeSubscription(request, env);
      return jsonResponse(request, env, { error: "not_found" }, 404);
    } catch (error) {
      console.error("push_request_failed", error instanceof Error ? error.message : "unknown");
      return jsonResponse(request, env, { error: "push_request_failed" }, 500);
    }
  },
};

export { createVapidJwt, encryptWebPushPayload, normalizedConfig, runPushMonitor };
