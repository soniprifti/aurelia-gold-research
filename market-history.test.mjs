import assert from "node:assert/strict";
import test from "node:test";
import {
  fetchHistoryPage, findHistorySource, mergeHistoryBars, parseBinanceCandles, parseCoinbaseCandles,
} from "./market-history.mjs";

const jsonResponse = body => ({ ok: true, json: async () => body });

test("Binance candles are validated and sorted into chart rows", () => {
  const rows = parseBinanceCandles([
    [2000, "12", "14", "11", "13", "2"],
    [1000, "10", "13", "9", "12", "1"],
    [3000, "0", "0", "0", "0", "0"],
  ]);
  assert.deepEqual(rows.map(row => [row.time, row.open, row.close]), [[1000, 10, 12], [2000, 12, 13]]);
  assert.equal(rows[0].openTime, new Date(1000).toISOString());
  assert.equal(rows[0].isOpen, false);
  assert.equal(parseBinanceCandles([[1000, "10", "13", "9", "12", "1", 1999]], 1500).length, 0);
});

test("Coinbase candles map OHLC ordering and merge without duplicate timestamps", () => {
  const rows = parseCoinbaseCandles([
    [2, 9, 12, 10, 11, 3],
    [1, 8, 11, 9, 10, 2],
  ]);
  assert.deepEqual(rows.map(row => [row.time, row.open, row.high, row.low, row.close]), [
    [1000, 9, 11, 8, 10], [2000, 10, 12, 9, 11],
  ]);
  assert.deepEqual(mergeHistoryBars([rows[0]], rows).map(row => row.time), [1000, 2000]);
});

test("public source lookup prefers an exact active Binance.US market", async () => {
  const calls = [];
  const source = await findHistorySource("BTCUSD", "Crypto", async url => {
    calls.push(String(url));
    return jsonResponse({ symbols: [{ symbol: "BTCUSD", status: "TRADING" }] });
  });
  assert.deepEqual(source, { provider: "Binance.US", kind: "binance", symbol: "BTCUSD" });
  assert.equal(calls.length, 1);
});

test("Coinbase is used only as an exact public-market fallback", async () => {
  const source = await findHistorySource("STXUSDT", "Crypto", async url => String(url).includes("exchangeInfo")
    ? jsonResponse({ symbols: [] })
    : jsonResponse([{ id: "STX-USDT", status: "online", trading_disabled: false }]));
  assert.deepEqual(source, { provider: "Coinbase Exchange", kind: "coinbase", symbol: "STX-USDT" });
  assert.equal(await findHistorySource("EURUSD", "Forex", async () => { throw new Error("must not fetch"); }), null);
});

test("older Binance pages use the timestamp immediately before the oldest candle", async () => {
  let requested;
  const result = await fetchHistoryPage({ kind: "binance", symbol: "BTCUSD" }, "1h", { endTime: 123456 }, async url => {
    requested = new URL(url);
    return jsonResponse([[100000, "10", "12", "9", "11", "3"]]);
  });
  assert.equal(requested.searchParams.get("endTime"), "123456");
  assert.equal(requested.searchParams.get("limit"), "1000");
  assert.equal(result.bars[0].time, 100000);
  assert.equal(result.hasMore, false);
});

test("Coinbase hourly history is safely grouped into four-hour candles", async () => {
  const start = Date.UTC(2026, 0, 1) / 1000;
  const result = await fetchHistoryPage({ kind: "coinbase", symbol: "STX-USDT" }, "4h", {}, async () => jsonResponse([
    [start + 14_400, 12, 14, 13, 13.5, 4],
    [start + 3600, 9, 12, 10, 11, 2],
    [start, 8, 11, 9, 10, 1],
  ]));
  assert.equal(result.bars.length, 2);
  assert.deepEqual(result.bars.map(row => [row.open, row.high, row.low, row.close, row.volume]), [
    [9, 12, 8, 11, 3], [13, 14, 12, 13.5, 4],
  ]);
  assert.equal(result.hasMore, false);
});
