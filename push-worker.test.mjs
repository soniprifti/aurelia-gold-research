import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import pushService, { canRunAutomaticEntry, createVapidJwt, dailyPaperLossPaused, encryptWebPushPayload, normalizedConfig, replayAlertEvents, unifiedSignalSide } from "./push-worker.mjs";
import { DEFAULT_MODEL } from "./gracex.mjs";

const encoder = new TextEncoder();
const decode = value => Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")
  + "=".repeat((4 - value.length % 4) % 4)), char => char.charCodeAt(0));
const join = (...values) => {
  const output = new Uint8Array(values.reduce((size, value) => size + value.length, 0));
  let offset = 0;
  for (const value of values) { output.set(value, offset); offset += value.length; }
  return output;
};
const hmac = async (keyBytes, message) => {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
};
async function hkdfExpand(prk, info, length) {
  const output = new Uint8Array(length);
  let previous = new Uint8Array(0), offset = 0, counter = 1;
  while (offset < length) {
    previous = await hmac(prk, join(previous, info, Uint8Array.of(counter++)));
    const count = Math.min(previous.length, length - offset);
    output.set(previous.subarray(0, count), offset);
    offset += count;
  }
  return output;
}

test("VAPID authorization is a verifiable ES256 JWT scoped to the push service", async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const jwt = await createVapidJwt("https://push.example", privateJwk, "https://aurelia.example/", 1_800_000_000_000);
  const [header, body, signature] = jwt.split(".");
  const claims = JSON.parse(new TextDecoder().decode(decode(body)));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(decode(header))), { typ: "JWT", alg: "ES256" });
  assert.equal(claims.aud, "https://push.example");
  assert.equal(claims.exp, 1_800_043_200);
  assert.equal(claims.sub, "https://aurelia.example/");
  assert.equal(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey,
    decode(signature), encoder.encode(`${header}.${body}`)), true);
});

test("Web Push record decrypts with the subscriber ECDH key and auth secret", async () => {
  const subscriber = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", subscriber.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const b64 = value => btoa(String.fromCharCode(...value)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const payload = JSON.stringify({ title: "BTCUSD LONG trend watch", body: "Wait for confirmation." });
  const record = await encryptWebPushPayload({ keys: { p256dh: b64(publicKey), auth: b64(auth) } }, payload);
  assert.equal(record[20], 65);
  assert.deepEqual([...record.slice(16, 20)], [0, 0, 16, 0]);

  const salt = record.slice(0, 16), serverPublic = record.slice(21, 86), ciphertext = record.slice(86);
  const serverKey = await crypto.subtle.importKey("raw", serverPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: serverKey }, subscriber.privateKey, 256));
  const authPrk = await hmac(auth, shared);
  const inputKey = await hkdfExpand(authPrk, join(encoder.encode("WebPush: info\0"), publicKey, serverPublic), 32);
  const contentPrk = await hmac(salt, inputKey);
  const contentKey = await hkdfExpand(contentPrk, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(contentPrk, encoder.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["decrypt"]);
  const plaintext = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, key, ciphertext));
  assert.equal(plaintext.at(-1), 2);
  assert.equal(new TextDecoder().decode(plaintext.subarray(0, -1)), payload);
});

test("push config clamps unsupported modes and preserves valid models", () => {
  assert.deepEqual(normalizedConfig({ symbol: "ETHUSD", interval: "15m", mode: "strict", currentSide: "short", lastBarTime: 123 }), {
    symbol: "ETHUSD", interval: "15m", mode: "strict", model: { ...DEFAULT_MODEL, timeBarrierBars: 32 },
    autoPaperEnabled: false, killSwitch: false, direction: "auto", positions: [],
    riskPercent: 0.5, dailyLossLimitPct: 2,
    currentSide: "short", lastBarTime: 123, cooldownUntil: 0,
  });
  const fallback = normalizedConfig({ symbol: "bad symbol", interval: "10m", mode: "other", currentSide: "up" });
  assert.equal(fallback.symbol, "BTCUSD");
  assert.equal(fallback.interval, "15m");
  assert.equal(fallback.mode, "trend");
  assert.equal(fallback.currentSide, "none");
  assert.equal(normalizedConfig({ autoPaperEnabled: true, killSwitch: true }).autoPaperEnabled, false);
  assert.equal(normalizedConfig({ riskPercent: 3, dailyLossLimitPct: 20 }).riskPercent, 2);
  assert.equal(normalizedConfig({ riskPercent: 0, dailyLossLimitPct: 0 }).dailyLossLimitPct, 2);
});

test("push config keeps only valid paper positions and preserves their risk settings", () => {
  const config = normalizedConfig({ positions: [
    { sourceId: "trade-1", side: "LONG", signalAt: 100, openedAt: 200, entry: 100, stop: 95, target: 110,
      initialRisk: 5, riskPercentAtEntry: 1.25, automatic: true,
      marketContext: { interval: "5m", volatilityAtrPct: 0.45, trendStrength: 0.62, bias: "bullish" } },
    { sourceId: "invalid", side: "up", openedAt: 200, entry: 100, stop: 95, target: 110 },
  ] });
  assert.equal(config.positions.length, 1);
  assert.equal(config.positions[0].source, "browser");
  assert.equal(config.positions[0].automatic, true);
  assert.equal(config.positions[0].riskPercentAtEntry, 1.25);
  assert.deepEqual(config.positions[0].marketContext, {
    interval: "5m", volatilityAtrPct: 0.45, trendStrength: 0.62, bias: "bullish",
  });
  const missingContext = normalizedConfig({ positions: [{
    ...config.positions[0], marketContext: { interval: "5m", volatilityAtrPct: null, trendStrength: null, bias: "neutral" },
  }] });
  assert.deepEqual(missingContext.positions[0].marketContext, {
    interval: "5m", volatilityAtrPct: null, trendStrength: null, bias: "neutral",
  });
});

test("unified background entries require four matching timeframes and both higher confirmations", () => {
  const rows = ["1m", "5m", "15m", "1h", "4h"].map(interval => ({
    interval, status: "ready", watchSide: interval === "15m" ? "none" : "long",
    signalSide: interval === "15m" ? "none" : "long", biasSide: "long", qualityPassed: true,
  }));
  assert.equal(unifiedSignalSide(rows, "trend", "5m"), "long");
  assert.equal(unifiedSignalSide(rows.map(row => row.interval === "1h" ? { ...row, watchSide: "none" } : row), "trend", "5m"), "none");
  assert.equal(unifiedSignalSide(rows, "strict", "5m"), "long");
  assert.equal(unifiedSignalSide(rows.map(row => row.interval === "4h" ? { ...row, qualityPassed: false } : row), "strict", "5m"), "none");
  assert.equal(unifiedSignalSide(rows.slice(0, 4), "trend", "5m"), "none");
});

test("background entry checks require a fresh one-bar update and preserve only an aligned pending side", () => {
  const setup = {
    enabled: true, direction: "auto", oneBar: true, quoteFresh: true,
    consensusSide: "long", candidateSide: "long",
  };
  assert.equal(canRunAutomaticEntry(setup), true);
  assert.equal(canRunAutomaticEntry({ ...setup, quoteFresh: false }), false);
  assert.equal(canRunAutomaticEntry({ ...setup, oneBar: false }), false);
  assert.equal(canRunAutomaticEntry({ ...setup, killSwitch: true }), false);
  assert.equal(canRunAutomaticEntry({ ...setup, dailyLossPaused: true }), false);
  assert.equal(canRunAutomaticEntry({ ...setup, candidateSide: "none" }), false);
  assert.equal(canRunAutomaticEntry({ ...setup, candidateSide: "none", pendingSide: "long" }), true);
  assert.equal(canRunAutomaticEntry({ ...setup, pendingSide: "short" }), false);
});

test("background daily-loss guard uses saved exit risk and resets at UTC midnight", () => {
  const now = Date.UTC(2026, 1, 7, 14);
  const state = {
    riskPercent: 0.5, dailyLossLimitPct: 2,
    events: [
      { type: "STOP_LOSS", time: now - 1_000, pnlR: -3, riskPercentAtEntry: 0.5 },
      { type: "TAKE_PROFIT", time: now - 500, pnlR: 1, riskPercentAtEntry: 1 },
      { type: "STOP_LOSS", time: now - 86_401_000, pnlR: -10, riskPercentAtEntry: 0.5 },
    ],
  };
  assert.equal(dailyPaperLossPaused(state, now), false);
  assert.equal(dailyPaperLossPaused({ ...state, dailyLossLimitPct: 0.5 }, now), true);
});

test("background replay creates deduplicatable entry and exit events after the saved cursor", () => {
  const row = { symbol: "BTCUSD", interval: "5m", last_bar_time: 100 };
  const events = replayAlertEvents({
    status: "ready",
    signals: [{ side: "long", signalAt: 200, at: 500 }, { side: "short", signalAt: 100, at: 400 }],
    trades: [
      { side: "long", signalAt: 200, openedAt: 500, entry: 100, closedAt: 800, exit: 110, pnlPct: 10, exitReason: "TAKE PROFIT" },
      { side: "short", signalAt: 50, openedAt: 200, entry: 100, closedAt: 500, exit: 105, pnlPct: -5, exitReason: "STOP LOSS" },
    ],
  }, row, 100);
  assert.deepEqual(events.map(event => event.type), ["ENTRY", "SIGNAL", "ENTRY", "STOP_LOSS", "TAKE_PROFIT"]);
  assert.equal(events[1].side, "long");
  assert.match(events[0].body, /paper entry/);
  assert.equal(events[3].cursorTime, 400);
  assert.equal(events[4].tag, "aurelia-BTCUSD-5m-take_profit-200");
  assert.deepEqual(replayAlertEvents({ status: "ready", signals: [{ signalAt: 10, at: 20 }] }, {
    symbol: "BTCUSD", interval: "5m", last_bar_time: null,
  }), []);
});

test("background alerts retain the specific trailing stop label", () => {
  const events = replayAlertEvents({
    status: "ready", signals: [], trades: [{
      side: "long", signalAt: 50, openedAt: 200, entry: 100, stop: 104.25, target: 110,
      closedAt: 500, exit: 104.25, pnlPct: 4.15, pnlR: 0.83, stopStage: "TRAILING",
      exitReason: "TRAILING STOP",
    }],
  }, { symbol: "BTCUSD", interval: "5m", last_bar_time: 100 }, 100);
  const event = events.find(row => row.type === "STOP_LOSS");
  assert.equal(event.exitReason, "TRAILING STOP");
  assert.equal(event.title, "BTCUSD trailing stop");
  assert.match(event.body, /trailing stop at/);
});

test("journal state loads by browser token without a push subscription", async () => {
  const journalToken = "j".repeat(43);
  const trade = { id: "trade-1", symbol: "BTCUSD", status: "OPEN" };
  let selectedId = "";
  const env = {
    ALLOWED_ORIGIN: "https://soniprifti.github.io",
    DB: { prepare: sql => ({ bind: (...args) => {
      selectedId = args[0];
      if (sql.includes("FROM paper_trades")) return { all: async () => ({ results: [
        { trade_json: JSON.stringify(trade), updated_at: "2026-05-01T00:00:00.000Z" },
      ] }) };
      return { first: async () => ({ paper_state_json: JSON.stringify({ events: [{ type: "ENTRY" }] }) }) };
    } }) },
  };
  const response = await pushService.fetch(new Request("https://push.example/push/state", {
    method: "POST", headers: { Origin: env.ALLOWED_ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ journalToken }),
  }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    events: [], journal: [trade], journalCursor: "2026-05-01T00:00:00.000Z",
  });
  assert.equal(selectedId.length, 43);
  assert.notEqual(selectedId, journalToken);
  const denied = await pushService.fetch(new Request("https://push.example/push/state", {
    method: "POST", headers: { Origin: "https://other.example", "Content-Type": "application/json" }, body: JSON.stringify({ journalToken }),
  }), env);
  assert.equal(denied.status, 403);
});

test("paper journal writes use the hashed browser token and D1 journal key", async () => {
  const journalToken = "j".repeat(43);
  let batched = [];
  const env = {
    ALLOWED_ORIGIN: "https://soniprifti.github.io",
    DB: {
      prepare: sql => ({ bind: (...args) => ({ sql, args }) }),
      batch: async statements => { batched = statements; return []; },
    },
  };
  const trade = {
    id: "trade-1", symbol: "BTCUSD", interval: "5m", side: "LONG", status: "OPEN",
    entry: 100, stop: 95, target: 110, risk: 5,
    openedAt: "2026-05-01T00:00:00.000Z", updatedAt: "2026-05-01T00:01:00.000Z",
  };
  const response = await pushService.fetch(new Request("https://push.example/push/journal", {
    method: "POST", headers: { Origin: env.ALLOWED_ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ journalToken, trades: [trade] }),
  }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, saved: 1 });
  assert.equal(batched.length, 1);
  assert.match(batched[0].sql, /paper_trades \(journal_id,/);
  assert.match(batched[0].sql, /ON CONFLICT\(journal_id, trade_id\)/);
  assert.equal(batched[0].args[1], trade.id);
  assert.notEqual(batched[0].args[0], journalToken);

  const invalid = await pushService.fetch(new Request("https://push.example/push/journal", {
    method: "POST", headers: { Origin: env.ALLOWED_ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ journalToken: "bad", trades: [trade] }),
  }), env);
  assert.equal(invalid.status, 400);
});

test("kill switch persists disabled entries and flattens automatic paper positions at a fresh quote", async () => {
  const journalToken = "j".repeat(43);
  const journalId = createHash("sha256").update(journalToken).digest("base64url");
  const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/kill", keys: { p256dh: "key", auth: "auth" } };
  const position = {
    source: "worker", sourceId: "worker:BTCUSD:5m:100:long", side: "long", signalAt: 100, openedAt: 200,
    entry: 100, stop: 95, target: 110, risk: 5, initialRisk: 5, initialStop: 95,
    atrAtEntry: 2, stopAtrMultiple: 2.5, bestPrice: 104, stopStage: "TRAILING",
  };
  const priorState = { positions: [position], pending: { side: "short", signalAt: 300, risk: 5 }, cooldownUntil: 0, events: [] };
  let savedArgs, journalBatch = [];
  const env = {
    ALLOWED_ORIGIN: "https://soniprifti.github.io",
    DB: {
      prepare: sql => {
        if (sql.startsWith("SELECT")) return { bind: () => ({ first: async () => ({
          symbol: "BTCUSD", interval: "5m", mode: "trend", model_json: JSON.stringify(DEFAULT_MODEL),
          auto_paper_enabled: 1, direction: "auto", paper_state_json: JSON.stringify(priorState), journal_id: journalId,
        }) }) };
        if (sql.startsWith("INSERT INTO push_subscriptions")) {
          return { bind: (...args) => { savedArgs = args; return { run: async () => ({ success: true, meta: { changes: 1 } }) }; } };
        }
        return { bind: (...args) => ({ sql, args }) };
      },
      batch: async statements => { journalBatch = statements; return []; },
    },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ BTCUSD: {
    bid: 105, ask: 105.1, mid: 105.05, quoteAgeSeconds: 1, marketState: "open", stale: false,
  } }), { status: 200, headers: { "Content-Type": "application/json" } });
  try {
    const response = await pushService.fetch(new Request("https://push.example/push/subscribe", {
      method: "POST", headers: { Origin: env.ALLOWED_ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ subscription, journalToken, config: {
        symbol: "BTCUSD", interval: "5m", mode: "trend", model: DEFAULT_MODEL,
        autoPaperEnabled: true, killSwitch: true, direction: "auto", positions: [], lastBarTime: 500,
      } }),
    }), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, flattened: 1, remaining: 0 });
    assert.equal(savedArgs[6], 0);
    assert.equal(savedArgs[12], journalId);
    assert.equal(journalBatch.length, 1);
    assert.equal(journalBatch[0].args[0], journalId);
    const state = JSON.parse(savedArgs[10]);
    assert.deepEqual(state.positions, []);
    assert.equal(state.pending, null);
    assert.equal(state.killSwitch, true);
    assert.equal(state.events[0].type, "KILL_SWITCH");
    assert.equal(state.events[0].exit, 105);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
