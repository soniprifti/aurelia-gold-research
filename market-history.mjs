const BINANCE_API = "https://api.binance.us/api/v3";
const COINBASE_API = "https://api.exchange.coinbase.com";
const BINANCE_LIMIT = 1000;
const COINBASE_LIMIT = 300;
const GRANULARITY = Object.freeze({ "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14_400 });
const COINBASE_GRANULARITY = Object.freeze({ "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 3600 });
const catalogPromises = { binance: null, coinbase: null };

async function readJson(url, fetchImpl) {
  const response = await fetchImpl(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`History source returned ${response.status}.`);
  return response.json();
}

function catalog(url, fetchImpl, name) {
  if (fetchImpl !== globalThis.fetch) return readJson(url, fetchImpl);
  if (!catalogPromises[name]) {
    catalogPromises[name] = readJson(url, fetchImpl).catch(error => {
      catalogPromises[name] = null;
      throw error;
    });
  }
  return catalogPromises[name];
}

function validBar(time, open, high, low, close, volume = 0) {
  const bar = { time: Number(time), open: Number(open), high: Number(high), low: Number(low), close: Number(close), volume: Number(volume) };
  if (!Object.values(bar).every(Number.isFinite) || bar.time <= 0
    || Math.min(bar.open, bar.high, bar.low, bar.close) <= 0 || bar.low > bar.high) return null;
  bar.openTime = new Date(bar.time).toISOString();
  bar.isOpen = false;
  return bar;
}

export function parseBinanceCandles(rows, now = Date.now()) {
  return (Array.isArray(rows) ? rows : []).map(row => Array.isArray(row)
    && (row[6] === undefined || Number(row[6]) < now)
    ? validBar(row[0], row[1], row[2], row[3], row[4], row[5]) : null)
    .filter(Boolean).sort((a, b) => a.time - b.time);
}

export function parseCoinbaseCandles(rows) {
  return (Array.isArray(rows) ? rows : []).map(row => Array.isArray(row)
    ? validBar(Number(row[0]) * 1000, row[3], row[2], row[1], row[4], row[5]) : null)
    .filter(Boolean).sort((a, b) => a.time - b.time);
}

function aggregateFourHour(rows) {
  const buckets = new Map();
  for (const bar of rows) {
    const time = Math.floor(bar.time / 14_400_000) * 14_400_000;
    const current = buckets.get(time);
    if (!current) buckets.set(time, { ...bar, time, openTime: new Date(time).toISOString() });
    else {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.volume += bar.volume;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

export async function findHistorySource(symbol, type, fetchImpl = globalThis.fetch) {
  if (type !== "Crypto") return null;
  let catalogError = false;
  try {
    const info = await catalog(`${BINANCE_API}/exchangeInfo`, fetchImpl, "binance");
    const market = info.symbols?.find(row => row.symbol === symbol && row.status === "TRADING");
    if (market) return { provider: "Binance.US", kind: "binance", symbol: market.symbol };
  } catch { catalogError = true; }
  try {
    const products = await catalog(`${COINBASE_API}/products`, fetchImpl, "coinbase");
    const market = products.find(row => row.id.replaceAll("-", "") === symbol
      && row.status === "online" && row.trading_disabled !== true);
    if (market) return { provider: "Coinbase Exchange", kind: "coinbase", symbol: market.id };
  } catch { catalogError = true; }
  if (catalogError) throw new Error("Could not verify all public crypto history catalogs.");
  return null;
}

function coinbaseRange(interval, endTime) {
  const step = COINBASE_GRANULARITY[interval];
  const end = Math.floor(Number(endTime) / 1000 / step) * step;
  const start = end - step * (COINBASE_LIMIT - 1);
  return { step, start, end };
}

export async function fetchHistoryPage(source, interval, { endTime = null } = {}, fetchImpl = globalThis.fetch) {
  if (!GRANULARITY[interval]) throw new Error(`Unsupported history interval: ${interval}`);
  let bars, hasMore;
  if (source?.kind === "binance") {
    const url = new URL(`${BINANCE_API}/klines`);
    url.search = new URLSearchParams({ symbol: source.symbol, interval, limit: String(BINANCE_LIMIT) });
    if (endTime !== null && Number.isFinite(Number(endTime))) {
      url.searchParams.set("endTime", String(Math.floor(Number(endTime))));
    }
    const rows = await readJson(url, fetchImpl);
    bars = parseBinanceCandles(rows);
    hasMore = rows.length === BINANCE_LIMIT;
  } else if (source?.kind === "coinbase") {
    const range = coinbaseRange(interval, endTime ?? Date.now());
    const url = new URL(`${COINBASE_API}/products/${encodeURIComponent(source.symbol)}/candles`);
    url.search = new URLSearchParams({ granularity: String(range.step), start: new Date(range.start * 1000).toISOString(), end: new Date(range.end * 1000).toISOString() });
    const rows = await readJson(url, fetchImpl);
    const parsed = parseCoinbaseCandles(rows);
    hasMore = rows.length >= COINBASE_LIMIT;
    bars = interval === "4h" ? aggregateFourHour(parsed) : parsed;
    const duration = GRANULARITY[interval] * 1000;
    bars = bars.filter(bar => bar.time + duration <= Date.now());
  } else {
    throw new Error("No supported public history source was selected.");
  }
  return { bars, hasMore };
}

export function mergeHistoryBars(existing, incoming) {
  const byTime = new Map();
  for (const row of [...(existing || []), ...(incoming || [])]) {
    if (row && Number.isFinite(Number(row.time))) byTime.set(Number(row.time), row);
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}
