export const INTERVAL_MS = Object.freeze({ "1m": 60_000, "5m": 300_000, "15m": 900_000, "30m": 1_800_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000 });
export const HIGHER_INTERVAL = Object.freeze({ "1m": "5m", "5m": "15m", "15m": "1h", "1h": "4h", "4h": "1d" });
export const SCAN_INTERVALS = Object.freeze(["1m", "5m", "15m", "1h", "4h"]);
export const MAX_OPEN_AUTO_PAPER = 1;
// GraceX intelligence per timeframe, from the user's trading reference (pages 2-4): EMA fast/mid/slow
// (fast x mid is the trigger, slow is the structure filter), RSI and MACD lengths, breakout volume,
// and a stop inside the reference ATR range. ADX/DMI 14 and 20-bar volume apply on every timeframe.
export const TIMEFRAME_PROFILES = Object.freeze({
  "1m": Object.freeze({ fast: 9, slow: 21, trend: 50, rsiLength: 7, macd: [6, 13, 5], stopAtrMultiple: 1.5, rewardRisk: 2, timeBarrierBars: 18 }),
  "5m": Object.freeze({ fast: 9, slow: 21, trend: 50, rsiLength: 9, macd: [8, 17, 5], stopAtrMultiple: 1.6, rewardRisk: 2, timeBarrierBars: 24 }),
  "15m": Object.freeze({ fast: 9, slow: 21, trend: 50, rsiLength: 14, macd: [12, 26, 9], stopAtrMultiple: 1.75, rewardRisk: 2, timeBarrierBars: 32 }),
  "1h": Object.freeze({ fast: 20, slow: 50, trend: 200, rsiLength: 14, macd: [12, 26, 9], stopAtrMultiple: 2, rewardRisk: 2.25, timeBarrierBars: 36 }),
  "4h": Object.freeze({ fast: 20, slow: 50, trend: 200, rsiLength: 14, macd: [12, 26, 9], stopAtrMultiple: 2, rewardRisk: 2.5, timeBarrierBars: 40 }),
});
const FAST_PERIODS = [5, 8, 13];
const SLOW_PERIODS = [21, 34, 55];
const STOP_MULTIPLES = [1, 1.5, 2, 2.5];
const REWARD_RISKS = [2, 2.5];
export const ROUND_TRIP_COST_PCT = 0.2;
const BREAK_EVEN_TRIGGER_R = 1;
const TRAIL_TRIGGER_R = 1.5;
const TRAIL_ATR_MULTIPLE = 1.5;

export const DEFAULT_MODEL = Object.freeze({
  fast: 8, slow: 34, stopAtrMultiple: 1.5, rewardRisk: 2,
  useMacd: true, useRsi: true, useHigherTimeframe: true, useBollinger: false, useVwap: true,
});

export function advanceTrailingStop(position, favorablePrice, roundTripCostPct = ROUND_TRIP_COST_PCT) {
  const side = String(position?.side || "").toLowerCase();
  const direction = side === "long" ? 1 : side === "short" ? -1 : 0;
  const entry = Number(position?.entry), stop = Number(position?.stop), price = Number(favorablePrice);
  const initialStop = Number(position?.initialStop ?? stop);
  const initialRisk = Number(position?.initialRisk ?? position?.risk) || Math.abs(entry - initialStop);
  const stopAtrMultiple = Number(position?.stopAtrMultiple);
  const savedAtr = Number(position?.atrAtEntry);
  const atrAtEntry = Number.isFinite(savedAtr) && savedAtr > 0 ? savedAtr
    : initialRisk / (Number.isFinite(stopAtrMultiple) && stopAtrMultiple > 0 ? stopAtrMultiple : DEFAULT_MODEL.stopAtrMultiple);
  if (!direction || ![entry, stop, initialRisk, atrAtEntry, price].every(Number.isFinite)
    || entry <= 0 || stop <= 0 || initialRisk <= 0 || atrAtEntry <= 0 || price <= 0) return null;

  const savedBest = Number(position?.bestPrice);
  const baseBest = Number.isFinite(savedBest) && savedBest > 0 ? savedBest : entry;
  const bestPrice = direction > 0 ? Math.max(entry, baseBest, price) : Math.min(entry, baseBest, price);
  const favorableR = direction * (bestPrice - entry) / initialRisk;
  const costPct = Math.max(0, Number(roundTripCostPct) || 0);
  let nextStop = stop, stopStage = "INITIAL";
  if (favorableR >= BREAK_EVEN_TRIGGER_R) {
    const breakEven = entry + direction * entry * costPct / 100;
    nextStop = direction > 0 ? Math.max(nextStop, breakEven) : Math.min(nextStop, breakEven);
    stopStage = "BREAK EVEN";
  }
  if (favorableR >= TRAIL_TRIGGER_R) {
    const trailing = bestPrice - direction * TRAIL_ATR_MULTIPLE * atrAtEntry;
    nextStop = direction > 0 ? Math.max(nextStop, trailing) : Math.min(nextStop, trailing);
    stopStage = "TRAILING";
  }
  return { initialStop, initialRisk, atrAtEntry, stopAtrMultiple: atrAtEntry ? initialRisk / atrAtEntry : stopAtrMultiple, bestPrice, stop: nextStop, stopStage };
}

export function validModel(model) {
  return Boolean(model && Number.isInteger(model.fast) && Number.isInteger(model.slow)
    && model.fast >= 3 && model.slow > model.fast && model.slow <= 100
    && Number.isFinite(model.stopAtrMultiple) && model.stopAtrMultiple >= 0.5 && model.stopAtrMultiple <= 5
    && Number.isFinite(model.rewardRisk) && model.rewardRisk >= 2 && model.rewardRisk <= 5
    && [model.useMacd, model.useRsi, model.useHigherTimeframe, model.useBollinger, model.useVwap].every(value => typeof value === "boolean"));
}

export function timeframeModel(interval, overrides = {}) {
  const profile = TIMEFRAME_PROFILES[interval] || TIMEFRAME_PROFILES["15m"];
  const supplied = validModel(overrides) ? overrides : overrides && typeof overrides === "object" ? overrides : {};
  return { ...DEFAULT_MODEL, ...profile, ...supplied, timeBarrierBars: profile.timeBarrierBars };
}

export function recoveryDelay(attempt) {
  const delays = [5_000, 15_000, 30_000, 60_000, 120_000];
  return delays[Math.min(delays.length - 1, Math.max(0, Math.floor(Number(attempt) || 0)))];
}

export function modelKey(symbol, interval, model) {
  if (!validModel(model)) return "";
  return [symbol, interval, model.fast, model.slow, model.stopAtrMultiple, model.rewardRisk,
    Number(model.useMacd), Number(model.useRsi), Number(model.useHigherTimeframe), Number(model.useBollinger), Number(model.useVwap)].join(":");
}

export function trendConfirmationMinimum(selected) {
  const count = Math.max(0, Math.floor(Number(selected) || 0));
  return count ? Math.ceil(count * 2 / 3) : 0;
}

export function wilsonInterval(successes, total) {
  const n = Math.floor(Number(total)), wins = Math.floor(Number(successes));
  if (!Number.isFinite(n) || !Number.isFinite(wins) || n <= 0 || wins < 0 || wins > n) return null;
  const z = 1.96, p = wins / n, z2 = z * z, denominator = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denominator;
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n) / denominator;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}

function normalizeBars(rows, interval) {
  const duration = INTERVAL_MS[interval];
  if (!duration || !Array.isArray(rows)) return [];
  return rows.filter(row => row && row.isOpen !== true).map(row => {
    const value = row.openTime ?? row.time;
    const time = typeof value === "number" ? value : Date.parse(value);
    return { time, closeTime: time + duration, open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume ?? row.vol) };
  }).filter(row => [row.time, row.closeTime, row.open, row.high, row.low, row.close].every(Number.isFinite) && row.closeTime <= Date.now() && row.open > 0 && row.high > 0
    && row.low > 0 && row.close > 0 && row.low <= row.open && row.open <= row.high
    && row.low <= row.close && row.close <= row.high)
    .sort((a, b) => a.time - b.time);
}

function ema(values, length) {
  const output = Array(values.length).fill(Number.NaN);
  if (!values.length) return output;
  const alpha = 2 / (length + 1);
  output[0] = values[0];
  for (let i = 1; i < values.length; i++) output[i] = alpha * values[i] + (1 - alpha) * output[i - 1];
  return output;
}

function atr(bars, length = 14) {
  const output = Array(bars.length).fill(Number.NaN);
  for (let i = 0; i < bars.length; i++) {
    const previous = i ? bars[i - 1].close : Number.NaN;
    const range = i ? Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - previous), Math.abs(bars[i].low - previous)) : bars[i].high - bars[i].low;
    output[i] = i ? (output[i - 1] * (length - 1) + range) / length : range;
  }
  return output;
}

function rsi(values, length = 14) {
  const output = Array(values.length).fill(Number.NaN);
  if (values.length <= length) return output;
  let gain = 0, loss = 0;
  for (let i = 1; i <= length; i++) {
    const change = values[i] - values[i - 1];
    gain += Math.max(0, change); loss += Math.max(0, -change);
  }
  gain /= length; loss /= length;
  output[length] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = length + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    gain = (gain * (length - 1) + Math.max(0, change)) / length;
    loss = (loss * (length - 1) + Math.max(0, -change)) / length;
    output[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return output;
}

function bands(values, length = 20, width = 2) {
  const middle = Array(values.length).fill(Number.NaN), upper = [...middle], lower = [...middle];
  for (let i = length - 1; i < values.length; i++) {
    const sample = values.slice(i - length + 1, i + 1), mean = sample.reduce((sum, value) => sum + value, 0) / length;
    const deviation = Math.sqrt(sample.reduce((sum, value) => sum + (value - mean) ** 2, 0) / length);
    middle[i] = mean; upper[i] = mean + width * deviation; lower[i] = mean - width * deviation;
  }
  return { middle, upper, lower };
}

function volumeWeightedAverage(bars) {
  const output = Array(bars.length).fill(Number.NaN);
  let session = "", weighted = 0, volume = 0;
  for (let i = 0; i < bars.length; i++) {
    const key = new Date(bars[i].time).toISOString().slice(0, 10);
    if (key !== session) { session = key; weighted = 0; volume = 0; }
    const amount = Number(bars[i].volume);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    weighted += ((bars[i].high + bars[i].low + bars[i].close) / 3) * amount;
    volume += amount;
    output[i] = weighted / volume;
  }
  return output;
}

// Wilder ADX/DMI: trend strength and which side is pushing.
function directional(bars, length = 14) {
  const adx = Array(bars.length).fill(Number.NaN), plus = [...adx], minus = [...adx];
  let tr = 0, up = 0, down = 0, dx = 0;
  for (let i = 1; i < bars.length; i++) {
    const h = bars[i].high - bars[i - 1].high, l = bars[i - 1].low - bars[i].low;
    const range = Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - bars[i - 1].close), Math.abs(bars[i].low - bars[i - 1].close));
    const pdm = h > l && h > 0 ? h : 0, mdm = l > h && l > 0 ? l : 0;
    if (i <= length) { tr += range; up += pdm; down += mdm; if (i < length) continue; }
    else { tr = tr - tr / length + range; up = up - up / length + pdm; down = down - down / length + mdm; }
    plus[i] = tr ? 100 * up / tr : 0; minus[i] = tr ? 100 * down / tr : 0;
    const d = plus[i] + minus[i] ? 100 * Math.abs(plus[i] - minus[i]) / (plus[i] + minus[i]) : 0;
    dx = i === length ? d : (dx * (length - 1) + d) / length;
    if (i >= 2 * length) adx[i] = dx;
  }
  return { adx, plus, minus };
}

// Completed-bar volume ÷ average of the previous 20 bars (NaN without real volume).
function relativeVolume(bars, length = 20) {
  return bars.map((bar, i) => {
    if (i < length) return Number.NaN;
    const prior = bars.slice(i - length, i).map(row => Number(row.volume));
    if (!prior.every(v => Number.isFinite(v) && v > 0) || !(Number(bar.volume) > 0)) return Number.NaN;
    return Number(bar.volume) / (prior.reduce((a, b) => a + b, 0) / length);
  });
}

function featuresFor(bars, higher, interval, higherInterval, fast, slow, model = {}) {
  const close = bars.map(row => row.close), [mf, ms, mg] = Array.isArray(model.macd) ? model.macd : [12, 26, 9];
  const macdFast = ema(close, mf), macdSlow = ema(close, ms);
  const macdLine = macdFast.map((value, i) => value - macdSlow[i]);
  const macdSignal = ema(macdLine, mg), bollinger = bands(close);
  const higherEma = ema(higher.map(row => row.close), 8), higherIndex = Array(bars.length).fill(-1);
  const baseStep = INTERVAL_MS[interval];
  let cursor = 0;
  for (let i = 0; i < bars.length; i++) {
    const closeTime = bars[i].time + baseStep;
    while (cursor < higher.length && higher[cursor].closeTime <= closeTime) cursor++;
    higherIndex[i] = cursor - 1;
  }
  return {
    bars, close, fast: ema(close, fast), slow: ema(close, slow), atr: atr(bars), higherEma, higherIndex,
    macdHistogram: macdLine.map((value, i) => value - macdSignal[i]),
    rsi: rsi(close, model.rsiLength || 14), bollinger, vwap: volumeWeightedAverage(bars),
    trend: Number.isInteger(model.trend) ? ema(close, model.trend) : null, dmi: directional(bars), rvol: relativeVolume(bars),
  };
}

function marketQualityAt(bars, features, index) {
  const lookback = 10, start = index - lookback;
  if (start < 0) return { passed: false, reason: "not enough trend history" };
  let path = 0;
  for (let i = start + 1; i <= index; i++) path += Math.abs(bars[i].close - bars[i - 1].close);
  const efficiency = path ? Math.abs(bars[index].close - bars[start].close) / path : 0;
  const atrValue = features.atr[index], fast = features.fast[index], slow = features.slow[index];
  if (![atrValue, fast, slow].every(Number.isFinite) || atrValue <= 0) return { passed: false, reason: "ATR unavailable" };
  const separationAtr = Math.abs(fast - slow) / atrValue;
  const extensionAtr = Math.abs(bars[index].close - fast) / atrValue;
  const reason = efficiency < 0.2 ? "price action is choppy"
      : separationAtr < 0.08 ? "trend averages are too compressed"
      : extensionAtr > 3 ? "price is extended from its trend average" : "";
  return { passed: !reason, efficiency, separationAtr, extensionAtr, reason };
}

function signalAt(features, index, model) {
  if (index < 1 || !Number.isFinite(features.fast[index]) || !Number.isFinite(features.slow[index])) return null;
  const up = features.fast[index - 1] <= features.slow[index - 1] && features.fast[index] > features.slow[index];
  const down = features.fast[index - 1] >= features.slow[index - 1] && features.fast[index] < features.slow[index];
  if (!up && !down) return null;
  const long = up, close = features.close[index];
  const quality = marketQualityAt(features.bars, features, index);
  if (!quality.passed) return null;
  const higher = features.higherIndex[index];
  if (higher < 1 || !Number.isFinite(features.higherEma[higher]) || !Number.isFinite(features.higherEma[higher - 1])) return null;
  const higherChange = features.higherEma[higher] - features.higherEma[higher - 1];
  if (long ? higherChange <= 0 : higherChange >= 0) return null;
  if (model.useMacd && (!Number.isFinite(features.macdHistogram[index])
    || (long ? features.macdHistogram[index] <= 0 : features.macdHistogram[index] >= 0))) return null;
  if (model.useRsi && (!Number.isFinite(features.rsi[index])
    || (long ? features.rsi[index] < 50 || features.rsi[index] >= 70 : features.rsi[index] > 50 || features.rsi[index] <= 30))) return null;
  if (model.useBollinger) {
    const { middle, upper, lower } = features.bollinger;
    if (![middle[index], upper[index], lower[index]].every(Number.isFinite)) return null;
    if (long ? close < middle[index] || close > upper[index] : close > middle[index] || close < lower[index]) return null;
  }
  if (model.useVwap && (!Number.isFinite(features.vwap[index])
    || (long ? close < features.vwap[index] : close > features.vwap[index]))) return null;
  if (model.useHigherTimeframe) {
    const h = features.higherIndex[index];
    if (h < 1 || !Number.isFinite(features.higherEma[h]) || !Number.isFinite(features.higherEma[h - 1])) return null;
    if (up && features.higherEma[h] < features.higherEma[h - 1]) return null;
    if (down && features.higherEma[h] > features.higherEma[h - 1]) return null;
  }
  return long ? "long" : "short";
}

function trendConfirmationAt(bars, features, index, model) {
  const fast = features.fast[index], slow = features.slow[index];
  const bias = fast > slow ? "bullish" : fast < slow ? "bearish" : "neutral";
  const currentClose = bars[index].close;
  const higherIndex = features.higherIndex[index];
  const higherDirection = higherIndex > 0
    ? features.higherEma[higherIndex] > features.higherEma[higherIndex - 1] ? "bullish"
      : features.higherEma[higherIndex] < features.higherEma[higherIndex - 1] ? "bearish" : "neutral"
    : "unavailable";
  const histogram = features.macdHistogram[index];
  const macdDirection = histogram > 0 ? "bullish" : histogram < 0 ? "bearish" : "neutral";
  const rsiValue = features.rsi[index];
  const rsiDirection = rsiValue >= 50 && rsiValue < 70 ? "bullish"
    : rsiValue <= 50 && rsiValue > 30 ? "bearish" : "neutral";
  const band = features.bollinger;
  const bollingerDirection = currentClose >= band.middle[index] && currentClose <= band.upper[index] ? "bullish"
    : currentClose <= band.middle[index] && currentClose >= band.lower[index] ? "bearish" : "extended";
  const vwapValue = features.vwap[index];
  const vwapDirection = !Number.isFinite(vwapValue) ? "unavailable" : currentClose > vwapValue ? "bullish" : currentClose < vwapValue ? "bearish" : "neutral";
  // Reference checks: structure (price and mid EMA on the slow EMA's side), ADX 20+ with DMI on the
  // same side, and the bar's volume at or above its 20-bar average closing the same way.
  const trendLine = features.trend?.[index], slowLine = features.slow[index];
  const structureDirection = !Number.isFinite(trendLine) ? "unavailable" : currentClose > trendLine && slowLine > trendLine ? "bullish" : currentClose < trendLine && slowLine < trendLine ? "bearish" : "neutral";
  const adxValue = features.dmi?.adx[index], plusDi = features.dmi?.plus[index], minusDi = features.dmi?.minus[index];
  const adxDirection = !Number.isFinite(adxValue) ? "unavailable" : adxValue < 20 ? "weak" : plusDi > minusDi ? "bullish" : minusDi > plusDi ? "bearish" : "neutral";
  const rvolValue = features.rvol?.[index], bar = bars[index];
  const volumeDirection = !Number.isFinite(rvolValue) ? "unavailable" : rvolValue < 1 ? "quiet" : bar.close > bar.open ? "bullish" : bar.close < bar.open ? "bearish" : "neutral";
  const usable = direction => direction !== "unavailable";
  const checks = [
    [model.useMacd, macdDirection], [model.useRsi, rsiDirection], [model.useHigherTimeframe, higherDirection],
    [model.useBollinger, bollingerDirection], [model.useVwap && usable(vwapDirection), vwapDirection],
    [usable(structureDirection), structureDirection], [usable(adxDirection), adxDirection], [usable(volumeDirection), volumeDirection],
  ].filter(([on]) => on);
  const aligned = checks.filter(([, direction]) => direction === bias).length;
  const selected = checks.length;
  const minimum = trendConfirmationMinimum(selected);
  const quality = marketQualityAt(bars, features, index);
  const higherAligned = higherDirection === bias;
  const side = bias !== "neutral" && aligned >= minimum && higherAligned && quality.passed
    ? bias === "bullish" ? "long" : "short" : "none";
  const filterReason = !quality.passed ? quality.reason : !higherAligned ? "higher-timeframe direction does not align" : "";
  return { side, bias, aligned, selected, minimum, higherDirection, macdDirection, rsiDirection, bollingerDirection, vwapDirection, structureDirection, adxDirection, volumeDirection, quality, filterReason };
}

export function inspectLatestSetup(baseRows, higherRows, model = DEFAULT_MODEL, interval = "15m", higherInterval) {
  const selected = validModel(model) ? model : timeframeModel(interval, model);
  const higherTimeframe = higherInterval || HIGHER_INTERVAL[interval];
  const bars = normalizeBars(baseRows, interval), higher = normalizeBars(higherRows, higherTimeframe);
  if (bars.length < 40 || higher.length < 20) return null;
  const features = featuresFor(bars, higher, interval, higherTimeframe, selected.fast, selected.slow, selected);
  const index = bars.length - 1, h = features.higherIndex[index];
  if (!Number.isFinite(features.atr[index])) return null;
  const longCross = features.fast[index - 1] <= features.slow[index - 1] && features.fast[index] > features.slow[index];
  const shortCross = features.fast[index - 1] >= features.slow[index - 1] && features.fast[index] < features.slow[index];
  const higherDirection = h > 0 ? features.higherEma[h] > features.higherEma[h - 1] ? "bullish"
    : features.higherEma[h] < features.higherEma[h - 1] ? "bearish" : "neutral" : "unavailable";
  const rsiValue = features.rsi[index];
  const trend = trendConfirmationAt(bars, features, index, selected);
  return {
    signalSide: signalAt(features, index, selected) || "none",
    watchSide: trend.side,
    bias: trend.bias, atr: features.atr[index],
    lastClosedBar: bars[index], indicators: {
      ema: `EMA ${selected.fast}/${selected.slow} ${trend.bias}`,
      macd: `${trend.macdDirection} · ${features.macdHistogram[index].toPrecision(4)}`,
      rsi: `RSI ${Number.isFinite(rsiValue) ? rsiValue.toFixed(1) : "—"} · ${trend.rsiDirection}`,
      higher: `Higher-timeframe ${higherDirection}`,
      bollinger: `Bollinger ${trend.bollingerDirection}`,
      vwap: Number.isFinite(features.vwap[index]) ? `VWAP ${trend.vwapDirection} · ${features.vwap[index].toPrecision(6)}` : "VWAP volume unavailable",
      structure: selected.trend ? `EMA ${selected.trend} structure ${trend.structureDirection}` : "Structure unavailable",
      adx: Number.isFinite(features.dmi.adx[index]) ? `ADX ${features.dmi.adx[index].toFixed(1)} · ${trend.adxDirection}` : "ADX warming up",
      volume: Number.isFinite(features.rvol[index]) ? `Volume ${features.rvol[index].toFixed(2)}× · ${trend.volumeDirection}` : "Volume unavailable",
    },
    confluence: { aligned: trend.aligned, selected: trend.selected, minimum: trend.minimum, allAligned: trend.aligned === trend.selected },
    filterReason: trend.filterReason,
    quality: trend.quality,
  };
}

export function replayPaperSignals(baseRows, higherRows, options = {}) {
  const interval = options.interval || "15m", higherInterval = options.higherInterval || HIGHER_INTERVAL[interval];
  const bars = normalizeBars(baseRows, interval), higher = normalizeBars(higherRows, higherInterval);
  if (bars.length < 40 || higher.length < 20) {
    return { status: "insufficient", bars: bars.length, higherBars: higher.length, trades: [], signals: [], openPositions: [], pending: null, summary: null };
  }
  const indicators = normalizedIndicators(options.indicators);
  const fallbackModel = {
    ...indicators,
    ...(Number.isFinite(Number(options.stopAtrMultiple)) && Number(options.stopAtrMultiple) > 0
      ? { stopAtrMultiple: Number(options.stopAtrMultiple) } : {}),
    ...(Number.isFinite(Number(options.rewardRisk)) && Number(options.rewardRisk) >= 2
      ? { rewardRisk: Number(options.rewardRisk) } : {}),
  };
  const model = timeframeModel(interval, validModel(options.model) ? options.model : fallbackModel);
  const mode = options.signalMode === "strict" ? "strict" : "trend";
  const costPct = Number.isFinite(Number(options.roundTripCostPct)) && Number(options.roundTripCostPct) >= 0
    ? Number(options.roundTripCostPct) : ROUND_TRIP_COST_PCT;
  const maxOpenPositions = Math.max(1, Math.floor(Number(options.maxOpenPositions) || 100));
  const cooldownValue = Number(options.cooldownBars);
  const cooldownBars = Number.isFinite(cooldownValue) ? Math.max(0, Math.min(100, Math.floor(cooldownValue))) : 3;
  let cooldownUntil = Number.isFinite(Number(options.cooldownUntil)) ? Math.max(0, Number(options.cooldownUntil)) : 0;
  const features = featuresFor(bars, higher, interval, higherInterval, model.fast, model.slow, model);
  const seeded = Array.isArray(options.initialPositions) ? options.initialPositions : [];
  const open = seeded.filter(row => ["long", "short"].includes(row?.side)
    && [row.entry, row.stop, row.target, row.risk, row.openedAt, row.signalAt].every(value => Number.isFinite(Number(value)))
    && Number(row.entry) > 0 && Number(row.risk) > 0).map(row => ({
      side: row.side, signalAt: Number(row.signalAt), openedAt: Number(row.openedAt),
      entry: Number(row.entry), stop: Number(row.stop), target: Number(row.target), risk: Number(row.risk),
      initialStop: Number(row.initialStop) || Number(row.stop),
      initialRisk: Number(row.initialRisk) || Number(row.risk),
      atrAtEntry: Number(row.atrAtEntry) || Number(row.risk) / (Number(row.stopAtrMultiple) || model.stopAtrMultiple),
      stopAtrMultiple: Number(row.stopAtrMultiple) || model.stopAtrMultiple,
      bestPrice: Number(row.bestPrice) || Number(row.entry), stopStage: row.stopStage || "INITIAL",
      source: row.source === "browser" ? "browser" : "worker", sourceId: String(row.sourceId || ""),
      exit: null, closedAt: null, pnlPct: null, pnlR: null, exitReason: null, status: "OPEN", result: "OPEN",
    }));
  const trades = [...open], signals = [];
  const pendingSeed = options.initialPending;
  let pending = pendingSeed && ["long", "short"].includes(pendingSeed.side)
    && Number.isFinite(Number(pendingSeed.signalAt))
    ? { index: null, side: pendingSeed.side, signalAt: Number(pendingSeed.signalAt), risk: Number(pendingSeed.risk) } : null;
  const fromTime = options.fromTime === null || options.fromTime === undefined
    ? null : Number.isFinite(Number(options.fromTime)) ? Number(options.fromTime) : null;
  const allowEntries = options.allowEntries !== false;
  const blockedSignalTimes = new Set((Array.isArray(options.blockedSignalTimes) ? options.blockedSignalTimes : [])
    .map(Number).filter(Number.isFinite));
  const startIndex = Math.max(40, model.slow + 1);
  const barDuration = bars[0].closeTime - bars[0].time;
  const timeBarrierBars = model.timeBarrierBars || TIMEFRAME_PROFILES[interval]?.timeBarrierBars || 32;
  const cooling = time => time < cooldownUntil;
  const signalAtIndex = index => {
    if (blockedSignalTimes.has(bars[index].time)) return null;
    if (mode === "strict") return signalAt(features, index, model);
    const trend = trendConfirmationAt(bars, features, index, model);
    if (trend.side === "none" || index < 1) return null;
    const current = bars[index], previous = bars[index - 1], buffer = 0.1 * (features.atr[index] || 0);
    return trend.side === "long" && current.close > previous.high + buffer
      || trend.side === "short" && current.close < previous.low - buffer ? trend.side : null;
  };
  const closeTrade = (trade, price, reason, bar) => {
    const direction = trade.side === "long" ? 1 : -1;
    const grossPct = 100 * direction * (price - trade.entry) / trade.entry;
    const costR = costPct / 100 * trade.entry / trade.risk;
    trade.exit = price;
    trade.closedAt = bar.closeTime;
    trade.pnlPct = grossPct - costPct;
    trade.pnlR = direction * (price - trade.entry) / trade.risk - costR;
    trade.exitReason = reason === "STOP" ? paperStopExitReason(trade.pnlR, trade.stopStage) : reason;
    trade.status = "CLOSED";
    trade.result = classifyTradeOutcome(trade.pnlR)?.toUpperCase() || "UNAVAILABLE";
  };

  for (let index = startIndex; index < bars.length; index++) {
    const bar = bars[index];
    if (fromTime !== null && bar.time <= fromTime) continue;
    if (pending && open.length < maxOpenPositions && !cooling(bar.time)) {
      const signalTime = pending.index === null ? pending.signalAt : bars[pending.index].time;
      const signalIndex = pending.index === null ? index - 1 : pending.index;
      const risk = Number.isFinite(pending.risk) && pending.risk > 0
        ? pending.risk : features.atr[signalIndex] * model.stopAtrMultiple;
      const entry = bar.open, direction = pending.side === "long" ? 1 : -1;
      const stop = entry - direction * risk, target = entry + direction * risk * model.rewardRisk;
      if (risk > 0 && stop > 0 && target > 0) {
        const trade = {
          side: pending.side, signalAt: signalTime, openedAt: bar.time,
          entry, stop, target, risk, exit: null, closedAt: null, pnlPct: null, pnlR: null,
          initialStop: stop, initialRisk: risk, atrAtEntry: risk / model.stopAtrMultiple,
          stopAtrMultiple: model.stopAtrMultiple, bestPrice: entry, stopStage: "INITIAL",
          exitReason: null, status: "OPEN", result: "OPEN", source: "worker", sourceId: "",
          marketContext: {
            interval,
            volatilityAtrPct: features.atr[signalIndex] / features.close[signalIndex] * 100,
            trendStrength: marketQualityAt(bars, features, signalIndex).efficiency,
            bias: features.fast[signalIndex] > features.slow[signalIndex] ? "bullish" : "bearish",
          },
        };
        trades.push(trade);
        open.push(trade);
      }
    }
    pending = null;
    for (let i = open.length - 1; i >= 0; i--) {
      const trade = open[i], direction = trade.side === "long" ? 1 : -1;
      const stopHit = direction > 0 ? bar.low <= trade.stop : bar.high >= trade.stop;
      const targetHit = direction > 0 ? bar.high >= trade.target : bar.low <= trade.target;
      const elapsedBars = Math.max(0, Math.floor((bar.time - trade.openedAt) / barDuration));
      if (!stopHit && !targetHit && elapsedBars >= timeBarrierBars) {
        closeTrade(trade, bar.close, "TIME EXIT", bar);
        cooldownUntil = Math.max(cooldownUntil, bar.closeTime + cooldownBars * barDuration);
        open.splice(i, 1);
        continue;
      }
      if (!stopHit && !targetHit) {
        const updated = advanceTrailingStop(trade, direction > 0 ? bar.high : bar.low, costPct);
        if (updated) Object.assign(trade, updated);
        continue;
      }
      const exit = stopHit
        ? direction > 0 ? Math.min(bar.open, trade.stop) : Math.max(bar.open, trade.stop)
        : direction > 0 ? Math.max(bar.open, trade.target) : Math.min(bar.open, trade.target);
      closeTrade(trade, exit, stopHit ? "STOP" : "TAKE PROFIT", bar);
      cooldownUntil = Math.max(cooldownUntil, bar.closeTime + cooldownBars * barDuration);
      open.splice(i, 1);
    }
    if (index + 1 < bars.length && open.length < maxOpenPositions && !cooling(bar.time)) {
      const side = allowEntries ? signalAtIndex(index) : null;
      if (side) pending = { index, side, signalAt: bar.time, risk: features.atr[index] * model.stopAtrMultiple };
    } else if (index === bars.length - 1 && allowEntries && open.length < maxOpenPositions && !cooling(bar.time)) {
      const side = signalAtIndex(index);
      if (side) pending = { index, side, signalAt: bar.time, risk: features.atr[index] * model.stopAtrMultiple };
    }
    const strictSide = signalAt(features, index, model);
    if (strictSide && !blockedSignalTimes.has(bar.time) && !cooling(bar.time)) signals.push({ side: strictSide, signalAt: bar.time, at: bar.closeTime });
  }

  const closed = trades.filter(trade => trade.status === "CLOSED");
  const outcomes = closed.map(trade => classifyTradeOutcome(trade.pnlR));
  const wins = outcomes.filter(outcome => outcome === "win").length;
  const breakeven = outcomes.filter(outcome => outcome === "breakeven").length;
  const losses = outcomes.filter(outcome => outcome === "loss").length;
  const decisive = wins + losses;
  const netR = closed.reduce((sum, trade) => sum + trade.pnlR, 0);
  let equityR = 0, peakR = 0, maxDrawdownR = 0, gainR = 0, lossR = 0;
  for (const trade of [...closed].sort((a, b) => a.closedAt - b.closedAt)) {
    equityR += trade.pnlR;
    peakR = Math.max(peakR, equityR);
    maxDrawdownR = Math.max(maxDrawdownR, peakR - equityR);
    if (trade.pnlR > 0) gainR += trade.pnlR;
    else if (trade.pnlR < 0) lossR += Math.abs(trade.pnlR);
  }
  const lastClose = bars.at(-1).close;
  for (const trade of open) {
    const direction = trade.side === "long" ? 1 : -1;
    trade.unrealizedPct = 100 * direction * (lastClose - trade.entry) / trade.entry;
    trade.unrealizedR = direction * (lastClose - trade.entry) / trade.risk;
  }
  return {
    status: "ready", mode, bars: bars.length, higherBars: higher.length, cooldownBars, cooldownUntil, timeBarrierBars,
    startAt: bars[0].time, endAt: bars.at(-1).closeTime, costPct, trades, signals,
    openPositions: open.map(({ side, signalAt, openedAt, entry, stop, target, risk, initialStop, initialRisk, atrAtEntry, stopAtrMultiple, bestPrice, stopStage, source, sourceId, marketContext }) => ({
      side, signalAt, openedAt, entry, stop, target, risk, initialStop, initialRisk,
      atrAtEntry, stopAtrMultiple, bestPrice, stopStage, source, sourceId, marketContext,
    })),
    pending: pending ? {
      side: pending.side,
      signalAt: pending.index === null ? pending.signalAt : bars[pending.index].time,
      risk: Number.isFinite(pending.risk) && pending.risk > 0 ? pending.risk : null,
    } : null,
    summary: {
      total: trades.length, closed: closed.length, open: open.length, wins, breakeven, losses,
      winRate: decisive ? 100 * wins / decisive : null,
      winRate95: wilsonInterval(wins, decisive),
      totalR: netR, averageR: closed.length ? netR / closed.length : null,
      profitFactor: lossR ? gainR / lossR : gainR ? Infinity : null, maxDrawdownR,
    },
  };
}

function simulate(bars, features, model, start, end) {
  const trades = [];
  let position = null;
  const closePosition = (price, reason) => {
    const direction = position.side === "long" ? 1 : -1;
    const grossR = direction * (price - position.entry) / position.risk;
    const costR = (ROUND_TRIP_COST_PCT / 100 * position.entry) / position.risk;
    trades.push({ side: position.side, entry: position.entry, exit: price, reason, netR: grossR - costR });
    position = null;
  };

  for (let i = Math.max(1, start); i < end; i++) {
    const bar = bars[i];
    if (position) {
      const stopHit = position.side === "long" ? bar.low <= position.stop : bar.high >= position.stop;
      const targetHit = position.side === "long" ? bar.high >= position.target : bar.low <= position.target;
      const expired = i - position.openedIndex >= (model.timeBarrierBars || 32);
      if (stopHit) closePosition(position.side === "long" ? Math.min(bar.open, position.stop) : Math.max(bar.open, position.stop), "stop");
      else if (targetHit) closePosition(position.side === "long" ? Math.max(bar.open, position.target) : Math.min(bar.open, position.target), "target");
      else if (expired) closePosition(bar.close, "time");
      else {
        const updated = advanceTrailingStop(position, position.side === "long" ? bar.high : bar.low);
        if (updated) Object.assign(position, updated);
        const nextSignal = signalAt(features, i, model);
        if (nextSignal && nextSignal !== position.side) closePosition(bar.close, "reverse");
      }
    }
    if (!position && i + 1 < end) {
      const side = signalAt(features, i, model), risk = features.atr[i] * model.stopAtrMultiple;
      if (!side || !Number.isFinite(risk) || risk <= 0) continue;
      const entry = bars[i + 1].open, direction = side === "long" ? 1 : -1;
      const stop = entry - direction * risk, target = entry + direction * risk * model.rewardRisk;
      if (stop > 0 && target > 0) position = {
        side, entry, risk, stop, target, initialStop: stop, initialRisk: risk,
        atrAtEntry: risk / model.stopAtrMultiple, stopAtrMultiple: model.stopAtrMultiple,
        bestPrice: entry, stopStage: "INITIAL", openedIndex: i + 1,
      };
    }
  }
  if (position && end > start) closePosition(bars[end - 1].close, "window_end");
  return trades;
}

function metrics(trades) {
  const net = trades.map(trade => trade.netR);
  let equity = 0, peak = 0, maxDrawdownR = 0, wins = 0, breakeven = 0, losses = 0, gain = 0, loss = 0;
  for (const value of net) {
    equity += value;
    peak = Math.max(peak, equity);
    maxDrawdownR = Math.max(maxDrawdownR, peak - equity);
    const outcome = classifyTradeOutcome(value);
    if (outcome === "win") wins++;
    else if (outcome === "breakeven") breakeven++;
    else if (outcome === "loss") losses++;
    if (value > 0) gain += value;
    else if (value < 0) loss += Math.abs(value);
  }
  const decisive = wins + losses;
  const expectancyR = net.length ? equity / net.length : null;
  return {
    trades: net.length, wins, breakeven, losses, winRate: decisive ? wins / decisive : null,
    totalR: equity, expectancyR, maxDrawdownR,
    profitFactor: loss ? gain / loss : gain ? Infinity : null,
    score: expectancyR === null ? Number.NEGATIVE_INFINITY : expectancyR - 0.1 * maxDrawdownR / Math.sqrt(net.length),
  };
}

function candidateGrid(indicators, interval) {
  const rows = [];
  const timeBarrierBars = TIMEFRAME_PROFILES[interval]?.timeBarrierBars || TIMEFRAME_PROFILES["15m"].timeBarrierBars;
  for (const fast of FAST_PERIODS) for (const slow of SLOW_PERIODS) {
    if (fast >= slow) continue;
    for (const stopAtrMultiple of STOP_MULTIPLES) for (const rewardRisk of REWARD_RISKS) {
      rows.push({ fast, slow, stopAtrMultiple, rewardRisk, timeBarrierBars, ...indicators });
    }
  }
  return rows;
}

function sameModel(a, b) {
  return a.fast === b.fast && a.slow === b.slow && a.stopAtrMultiple === b.stopAtrMultiple
    && a.rewardRisk === b.rewardRisk && a.useMacd === b.useMacd && a.useRsi === b.useRsi
    && a.useHigherTimeframe === b.useHigherTimeframe && a.useBollinger === b.useBollinger && a.useVwap === b.useVwap;
}

function normalizedIndicators(indicators = {}) {
  return {
    useMacd: indicators.useMacd !== false,
    useRsi: indicators.useRsi === true,
    useHigherTimeframe: indicators.useHigherTimeframe !== false,
    useBollinger: indicators.useBollinger === true,
    useVwap: indicators.useVwap === true,
  };
}

function paperFeedback(trades, key) {
  const rows = (Array.isArray(trades) ? trades : []).filter(row => row?.automatic === true && row.status === "CLOSED"
    && !["MANUAL CLOSE", "KILL SWITCH"].includes(row.exitReason) && row.learningKey === key);
  const returns = rows.map(row => Number(row.pnlPct)).filter(Number.isFinite);
  return { trades: returns.length, averagePct: returns.length ? returns.reduce((sum, value) => sum + value, 0) / returns.length : null };
}

export function learnStrategy(baseRows, higherRows, options = {}) {
  const interval = options.interval || "15m", higherInterval = options.higherInterval || HIGHER_INTERVAL[interval];
  const indicators = normalizedIndicators(options.indicators);
  const bars = normalizeBars(baseRows, interval), higher = normalizeBars(higherRows, higherInterval);
  const trainEnd = Math.floor(bars.length * 0.6), validationEnd = Math.floor(bars.length * 0.8);
  const splits = { train: [0, trainEnd], validation: [trainEnd, validationEnd], test: [validationEnd, bars.length] };
  if (bars.length < 220 || higher.length < 30 || trainEnd < 100 || validationEnd - trainEnd < 35 || bars.length - validationEnd < 35) {
    return { status: "insufficient", promoted: false, reason: "Need more closed candles for a separated train, validation, and test run.", bars: bars.length, higherBars: higher.length, splits, params: DEFAULT_MODEL, baseline: null, validation: null, test: null, paper: null };
  }

  const cache = new Map();
  const features = model => {
    const key = `${model.fast}:${model.slow}`;
    if (!cache.has(key)) cache.set(key, featuresFor(bars, higher, interval, higherInterval, model.fast, model.slow, model));
    return cache.get(key);
  };
  const evaluate = (model, window) => metrics(simulate(bars, features(model), model, ...window));
  const baseline = timeframeModel(interval, indicators);
  const baselineTrain = evaluate(baseline, splits.train);
  const baselineValidation = evaluate(baseline, splits.validation);
  const baselineTest = evaluate(baseline, splits.test);
  const ranked = candidateGrid(indicators, interval).map(params => ({ params, train: evaluate(params, splits.train) }))
    .filter(row => row.train.trades >= 5 && Number.isFinite(row.train.score))
    .sort((a, b) => b.train.score - a.train.score)
    .slice(0, 12);
  if (!ranked.some(row => sameModel(row.params, baseline))) ranked.push({ params: baseline, train: baselineTrain });

  const validated = ranked.map(row => ({ ...row, validation: evaluate(row.params, splits.validation) }))
    .filter(row => row.validation.trades >= 3 && Number.isFinite(row.validation.score)
      && row.validation.expectancyR > 0.02 && row.validation.score > (baselineValidation.score || 0) + 0.05
      && !sameModel(row.params, baseline))
    .sort((a, b) => b.validation.score - a.validation.score);
  const chosen = validated[0] || null;
  const test = chosen ? evaluate(chosen.params, splits.test) : baselineTest;
  const key = chosen ? modelKey(options.symbol || "", interval, chosen.params) : "";
  const paper = chosen ? paperFeedback(options.paperTrades, key) : null;
  const paperBlocked = Boolean(chosen && paper.trades >= 8 && paper.averagePct <= 0);
  const testPassed = Boolean(chosen && test.trades >= 3 && test.expectancyR > 0.02
    && test.score > baselineTest.score);
  const promoted = Boolean(testPassed && !paperBlocked);
  const reason = !chosen ? "No candidate beat the baseline on validation; the existing rules remain active."
    : paperBlocked ? "Paper-trade results for this model are negative; the existing rules remain active."
      : !testPassed ? "The final unseen window did not confirm the candidate; the existing rules remain active."
        : "Candidate cleared validation and final-test checks. It is active for paper analysis only.";
  return {
    status: promoted ? "promoted" : chosen ? "rejected" : "baseline", promoted, reason,
    bars: bars.length, higherBars: higher.length, splits, params: promoted ? chosen.params : baseline,
    baseline: { train: baselineTrain, validation: baselineValidation, test: baselineTest },
    candidate: chosen ? { params: chosen.params, train: chosen.train, validation: chosen.validation, test } : null,
    validation: chosen?.validation || baselineValidation, test, paper,
  };
}

export function closedBars(rows) {
  return (Array.isArray(rows) ? rows : []).filter(row => row && row.isOpen !== true)
    .map(row => {
      const value = row.openTime ?? row.time;
      return {
        ...row,
        open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close),
        time: typeof value === "number" ? value : Date.parse(value),
      };
    })
    .filter(row => [row.open, row.high, row.low, row.close, row.time].every(Number.isFinite)
      && row.open > 0 && row.high > 0 && row.low > 0 && row.close > 0 && row.low <= row.open && row.open <= row.high
      && row.low <= row.close && row.close <= row.high)
    .sort((a, b) => a.time - b.time);
}

export function candleHistoryCoverage(rows) {
  const bars = closedBars(rows);
  return bars.length ? { count: bars.length, startAt: bars[0].time, endAt: bars.at(-1).time } : null;
}

export function quoteAgeSeconds(quote, now = Date.now()) {
  if (!quote) return null;
  const rawAge = quote.quoteAgeSeconds;
  const sourceAge = rawAge === null || rawAge === "" || rawAge === undefined ? NaN : Number(rawAge);
  const receivedAt = Number(quote.localReceivedAt);
  if (Number.isFinite(receivedAt) && receivedAt > 0) {
    return Math.max(0, Number.isFinite(sourceAge) ? sourceAge : 0) + Math.max(0, now - receivedAt) / 1000;
  }
  const timestamp = Date.parse(quote.lastQuoteAt || quote.timestamp || "");
  if (Number.isFinite(timestamp)) return Math.max(0, now - timestamp) / 1000;
  return Number.isFinite(sourceAge) && sourceAge >= 0 ? sourceAge : null;
}

export function quoteMidpoint(quote) {
  const mid = Number(quote?.mid);
  if (Number.isFinite(mid) && mid > 0) return mid;
  const bid = Number(quote?.bid), ask = Number(quote?.ask);
  if (Number.isFinite(bid) && bid > 0 && Number.isFinite(ask) && ask >= bid) return (bid + ask) / 2;
  if (Number.isFinite(bid) && bid > 0) return bid;
  return Number.isFinite(ask) && ask > 0 ? ask : null;
}

export function quoteIsFresh(quote, now = Date.now()) {
  const age = quoteAgeSeconds(quote, now);
  return Boolean(quote && quote.marketState !== "closed" && quote.stale !== true
    && Number.isFinite(age) && age <= 90 && quoteMidpoint(quote) !== null);
}

export function buildPlan(side, quote, atrValue, stopAtrMultiple = 1.5, rewardRisk = 2) {
  if (!["long", "short"].includes(side) || !quoteIsFresh(quote) || !Number.isFinite(atrValue) || atrValue <= 0
    || !Number.isFinite(stopAtrMultiple) || stopAtrMultiple < 0.5 || stopAtrMultiple > 5
    || !Number.isFinite(rewardRisk) || rewardRisk < 2 || rewardRisk > 5) return null;
  const entry = Number(side === "long" ? quote.ask || quote.mid : quote.bid || quote.mid);
  const risk = atrValue * stopAtrMultiple;
  const stop = side === "long" ? entry - risk : entry + risk;
  const target = side === "long" ? entry + risk * rewardRisk : entry - risk * rewardRisk;
  if (![entry, stop, target].every(Number.isFinite) || entry <= 0 || stop <= 0 || target <= 0) return null;
  return { side, entry, stop, target, risk, rewardRisk, stopAtrMultiple };
}

export function higherTimeframeFor(interval) {
  return HIGHER_INTERVAL[interval] || null;
}

export function liveCandleBars(closedRows, rawRows, quote, interval, now = Date.now()) {
  const closed = closedBars(closedRows), duration = INTERVAL_MS[interval], last = closed.at(-1);
  if (!duration || !last || !quoteIsFresh(quote, now)) return closed;
  const mid = Number(quote.mid || (Number(quote.bid) + Number(quote.ask)) / 2);
  if (!Number.isFinite(mid) || mid <= 0) return closed;
  const openRow = (Array.isArray(rawRows) ? rawRows : []).filter(row => row?.isOpen === true)
    .map(row => {
      const value = row.openTime ?? row.time;
      return { ...row, time: typeof value === "number" ? value : Date.parse(value) };
    })
    .filter(row => Number.isFinite(row.time) && Number(row.open) > 0)
    .sort((a, b) => a.time - b.time).at(-1);
  if (!openRow || openRow.time <= last.time || openRow.time > now + 5_000 || openRow.time + duration + 5_000 <= now) return closed;
  const open = Number(openRow.open);
  return [...closed, {
    time: openRow.time, open, high: Math.max(open, mid, Number(openRow.high) || open),
    low: Math.min(open, mid, Number(openRow.low) || open), close: mid, volume: Number(openRow.volume), isOpen: true,
  }];
}

// A stop inside the bid/ask spread is hit on entry (live: DKKHUF spread was ~15x the stop distance).
// Reference page 4: round-trip spread at most 20% of the planned risk, else skip the entry.
export function spreadTooWide(quote, risk, maxFraction = 0.2) {
  const bid = Number(quote?.bid), ask = Number(quote?.ask), r = Number(risk);
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || ask < bid || !(r > 0)) return false;
  return ask - bid > maxFraction * r;
}

export function automaticPaperPlan(analysis, quote, options = {}) {
  const side = analysis?.paperEntrySide || analysis?.signalSide;
  if (!analysis || !["long", "short"].includes(side)) return null;
  return buildPlan(side, quote, analysis.atr, Number(options.stopAtrMultiple), Number(options.rewardRisk));
}

export function autoPaperSignalSide(analysis, mode = "strict") {
  if (!analysis) return "none";
  if (mode !== "trend") return ["long", "short"].includes(analysis.signalSide) ? analysis.signalSide : "none";
  const side = analysis.watchSide, bars = analysis.bars || [];
  if (!["long", "short"].includes(side) || bars.length < 2) return "none";
  // Candle confirmation (reference page 3): the close clears the prior bar by at least 0.1 ATR.
  const current = bars.at(-1), previous = bars.at(-2), buffer = 0.1 * (Number(analysis.atr) || 0);
  return side === "long" && current.close > previous.high + buffer || side === "short" && current.close < previous.low - buffer ? side : "none";
}

export function unifiedAutoPaperSide(candidateSide, consensusSide) {
  return ["long", "short"].includes(candidateSide) && candidateSide === consensusSide ? candidateSide : "none";
}

// requireHigher=false is the "plain 4/5" research variant: no mandatory 1h and 4h confirmation.
export function combineTimeframeSignals(rows, { mode = "trend", selectedInterval = "5m", analysis, quoteFresh = true, requireHigher = true } = {}) {
  const waiting = (reason, aligned = 0, total = SCAN_INTERVALS.length) => ({ side: "none", aligned, total, reason });
  if (!quoteFresh) return waiting("Quote is stale or the market is closed.");
  if (!Array.isArray(rows)) return waiting("Waiting for timeframe checks.");
  const byInterval = new Map(rows.map(row => [row.interval, row]));
  // 1m is optional unless selected: one stale 1m feed must not block the whole market.
  const required = SCAN_INTERVALS.filter(interval => interval !== "1m" || selectedInterval === "1m");
  if (required.some(interval => byInterval.get(interval)?.status !== "ready")) return waiting(`${required.join(", ")} need usable closed-candle data.`);
  const ready = SCAN_INTERVALS.filter(interval => byInterval.get(interval)?.status === "ready");
  const strict = mode === "strict", side = strict ? analysis?.signalSide : analysis?.watchSide;
  if (!["long", "short"].includes(side)) return waiting(strict
    ? `Waiting for a fresh EMA crossover on ${selectedInterval}.` : `No aligned Trend watch on ${selectedInterval}.`);
  const confirms = row => strict ? row?.qualityPassed === true && row.biasSide === side : row?.watchSide === side;
  const total = ready.length, aligned = ready.filter(interval => confirms(byInterval.get(interval))).length;
  if (requireHigher) for (const interval of ["1h", "4h"]) if (!confirms(byInterval.get(interval))) return waiting(`${interval} must confirm the selected direction.`, aligned, total);
  if (aligned < total - 1) return waiting(`${aligned}/${total} intervals align; at least ${total - 1}/${total} are required.`, aligned, total);
  return { side, aligned, total, reason: `${aligned}/${total} interval checks align` + (requireHigher ? ", including 1h and 4h confirmation." : ".") };
}

export function canAutoPaperEnter({ enabled, direction, signalSide, barTime, quote, quoteFresh: suppliedFresh, alreadyRecorded = false, openPositions = 0, dailyLossPaused = false, cooldownUntil = 0 }) {
  return enabled === true && direction === "auto" && ["long", "short"].includes(signalSide)
    && Number.isFinite(Number(barTime)) && (suppliedFresh === true || quoteIsFresh(quote))
    && alreadyRecorded !== true && dailyLossPaused !== true && Number(barTime) >= Number(cooldownUntil || 0)
    && openPositions < MAX_OPEN_AUTO_PAPER;
}

export function analyzeMarket(baseRows, higherRows, quote, options = {}) {
  const interval = options.interval || "15m";
  const bars = closedBars(baseRows), higher = closedBars(higherRows);
  if (bars.length < 40 || higher.length < 20) return {
    bars, higher, signalSide: "none", watchSide: "none", plan: null,
    reason: "Not enough closed candles for a reliable calculation.",
  };
  const model = timeframeModel(interval, options.model || {
    ...normalizedIndicators(options.indicators),
    ...(Number.isFinite(Number(options.stopAtrMultiple)) && Number(options.stopAtrMultiple) > 0 ? { stopAtrMultiple: Number(options.stopAtrMultiple) } : {}),
    ...(Number.isFinite(Number(options.rewardRisk)) && Number(options.rewardRisk) >= 2 ? { rewardRisk: Number(options.rewardRisk) } : {}),
  });
  const readout = inspectLatestSetup(bars, higher, model, interval, higherTimeframeFor(interval));
  if (!readout) return { bars, higher, signalSide: "none", watchSide: "none", plan: null, reason: "Waiting for enough indicator history.", model };
  const signalSide = readout.signalSide, watchSide = readout.watchSide;
  const signalMode = options.signalMode === "trend" ? "trend" : "strict";
  const requested = options.direction || "auto", activeSide = signalMode === "trend" ? watchSide : signalSide;
  const planSide = requested === "auto" ? activeSide : requested;
  const plan = buildPlan(planSide, quote, readout.atr, model.stopAtrMultiple, model.rewardRisk);
  const sideLabel = side => side === "long" ? "Bullish" : "Bearish";
  const confirmationStatus = readout.confluence.selected
    ? `${readout.confluence.aligned}/${readout.confluence.selected} selected confirmations align (minimum ${readout.confluence.minimum})`
    : "EMA structure is the only selected confirmation";
  const reason = !quoteIsFresh(quote) ? "The latest quote is stale or the market is closed."
    : requested !== "auto" && signalSide === "none" ? `Hypothetical ${requested} scenario only; no fresh EMA crossover is active.`
      : signalMode === "trend" && watchSide !== "none" ? `${sideLabel(watchSide)} trend watch. ${confirmationStatus}; wait for a closed-candle price confirmation.`
        : signalMode === "trend" ? `No aligned trend watch. ${readout.filterReason ? `${readout.filterReason}; ` : ""}${confirmationStatus} with the ${readout.bias} bias.`
          : signalSide === "none" ? "No fresh EMA crossover trigger. Switch to Trend watch for the current directional bias."
            : `${sideLabel(signalSide)} EMA ${model.fast}/${model.slow} cross confirmed by selected indicators.`;
  return { bars, higher, quote, atr: readout.atr, signalSide, watchSide, signalMode, plan, reason, model, readout, lastClosedBar: readout.lastClosedBar };
}

function initialRiskFor(trade) {
  const entry = Number(trade?.entry), saved = Number(trade?.initialRisk ?? trade?.risk);
  if (Number.isFinite(saved) && saved > 0) return saved;
  const stop = Number(trade?.initialStop ?? trade?.stop);
  return Number.isFinite(entry) && Number.isFinite(stop) ? Math.abs(entry - stop) : 0;
}

export function paperPnl(trade, exit, roundTripCostPct = ROUND_TRIP_COST_PCT) {
  const side = String(trade?.side || "").toLowerCase(), direction = side === "long" ? 1 : side === "short" ? -1 : 0;
  const entry = Number(trade?.entry), risk = initialRiskFor(trade), price = Number(exit), cost = Math.max(0, Number(roundTripCostPct) || 0);
  if (!direction || ![entry, risk, price].every(Number.isFinite) || entry <= 0 || risk <= 0 || price <= 0) return { pnlPct: null, pnlR: null };
  return { pnlPct: 100 * direction * (price - entry) / entry - cost, pnlR: direction * (price - entry) / risk - cost / 100 * entry / risk };
}

export function tradeResultR(trade) {
  const saved = trade?.pnlR === null || trade?.pnlR === undefined ? Number.NaN : Number(trade.pnlR);
  if (Number.isFinite(saved)) return saved;
  const risk = initialRiskFor(trade), exit = Number(trade?.exit);
  return Number.isFinite(risk) && risk > 0 && Number.isFinite(exit) ? paperPnl(trade, exit).pnlR : null;
}

export function classifyTradeOutcome(resultR) {
  const value = resultR === null || resultR === undefined || resultR === "" ? Number.NaN : Number(resultR);
  if (!Number.isFinite(value)) return null;
  return value > 0.05 ? "win" : value < -0.05 ? "loss" : "breakeven";
}

export function paperStopExitReason(resultR, stopStage) {
  const value = resultR === null || resultR === undefined || resultR === "" ? Number.NaN : Number(resultR);
  if (Number.isFinite(value) && (value > 0.05 || value > 0 && stopStage === "TRAILING")) return "TRAILING STOP";
  if (classifyTradeOutcome(value) === "breakeven") return "BREAKEVEN STOP";
  return "STOP LOSS";
}

export function managePaperTrade(trade, quote) {
  if (!quoteIsFresh(quote)) return null;
  const side = String(trade?.side || "").toLowerCase();
  const exit = Number(side === "long" ? quote.bid || quote.mid : side === "short" ? quote.ask || quote.mid : NaN);
  const stop = Number(trade?.stop), target = Number(trade?.target);
  if (![exit, stop, target].every(Number.isFinite)) return null;
  const stopHit = side === "long" ? exit <= stop : exit >= stop, targetHit = side === "long" ? exit >= target : exit <= target;
  if (stopHit || targetHit) {
    const pnl = paperPnl(trade, exit);
    return { updates: null, exit: {
      exit, ...pnl, reason: stopHit ? paperStopExitReason(pnl.pnlR, trade.stopStage) : "TAKE PROFIT",
      closedAt: quote.timestamp || new Date().toISOString(),
    } };
  }
  const updates = advanceTrailingStop({ ...trade, side }, exit, ROUND_TRIP_COST_PCT);
  return updates ? { updates, exit: null } : null;
}

export function paperExit(trade, quote) { return managePaperTrade(trade, quote)?.exit || null; }

export function paperUnrealizedR(trade, quote) {
  if (!trade || !quoteIsFresh(quote)) return null;
  const side = String(trade.side || "").toLowerCase(), entry = Number(trade.entry);
  const price = Number(side === "long" ? quote.bid || quote.mid : side === "short" ? quote.ask || quote.mid : NaN);
  const risk = initialRiskFor(trade);
  return [entry, price, risk].every(Number.isFinite) && entry > 0 && price > 0 && risk > 0 ? paperPnl(trade, price).pnlR : null;
}

export function paperRiskBudget(plan, settings = {}, asset = {}) {
  const accountSize = Number(settings.accountSize), riskPercent = Number(settings.riskPercent);
  const entry = Number(plan?.entry), distance = Math.abs(entry - Number(plan?.stop));
  if (![accountSize, riskPercent, entry, distance].every(Number.isFinite) || accountSize <= 0 || riskPercent <= 0 || entry <= 0 || distance <= 0) return null;
  const riskAmount = accountSize * riskPercent / 100, symbol = String(asset.symbol || "").toUpperCase(), type = asset.type || "Crypto";
  const sizeUnits = type === "Crypto" || /^[A-Z]{3}USD$/.test(symbol) && !symbol.startsWith("USD")
    ? riskAmount / distance : /^USD[A-Z]{3}$/.test(symbol) ? riskAmount * entry / distance : null;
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
    const resultR = tradeResultR(trade), riskPercent = Number(trade.riskPercentAtEntry);
    if (Number.isFinite(resultR)) netPct += resultR * (Number.isFinite(riskPercent) && riskPercent > 0 ? riskPercent : 0.5);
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
  const open = marketTrades.filter(trade => trade.status === "OPEN").sort((a, b) => Date.parse(b.openedAt || "") - Date.parse(a.openedAt || ""));
  if (open.length) return { type: "OPEN", trade: open[0], count: open.length, pnlR: paperUnrealizedR(open[0], quote) };
  const side = mode === "strict" ? analysis?.signalSide : analysis?.watchSide;
  if (side === "long" || side === "short") return { type: "WATCHING", side };
  const closed = marketTrades.filter(trade => trade.status === "CLOSED").sort((a, b) => Date.parse(b.closedAt || "") - Date.parse(a.closedAt || ""));
  if (closed.length) return { type: "CLOSED", trade: closed[0], pnlR: tradeResultR(closed[0]) };
  return { type: "WAITING" };
}

export function summarizeJournal(trades = []) {
  const rows = Array.isArray(trades) ? trades : [], closed = rows.filter(trade => trade.status !== "OPEN");
  const outcomes = closed.map(trade => classifyTradeOutcome(tradeResultR(trade)));
  const wins = outcomes.filter(outcome => outcome === "win").length;
  const breakeven = outcomes.filter(outcome => outcome === "breakeven").length;
  const losses = outcomes.filter(outcome => outcome === "loss").length;
  const decisive = wins + losses;
  const robotTrades = rows.filter(trade => trade.automatic === true);
  const robotManualClosed = robotTrades.filter(trade => trade.status !== "OPEN" && trade.exitReason === "MANUAL CLOSE").length;
  const robotControlClosed = robotTrades.filter(trade => trade.status !== "OPEN" && trade.exitReason === "KILL SWITCH").length;
  const robotClosed = robotTrades.filter(trade => trade.status !== "OPEN" && !["MANUAL CLOSE", "KILL SWITCH"].includes(trade.exitReason));
  const robotReturns = robotClosed.map(trade => ({ trade, r: tradeResultR(trade) })).filter(row => Number.isFinite(row.r))
    .sort((a, b) => Date.parse(a.trade.closedAt || "") - Date.parse(b.trade.closedAt || ""));
  let equityR = 0, peakR = 0, maxDrawdownR = 0, gainR = 0, lossR = 0;
  const equityCurve = robotReturns.map(row => {
    equityR += row.r; peakR = Math.max(peakR, equityR); maxDrawdownR = Math.max(maxDrawdownR, peakR - equityR);
    if (row.r > 0) gainR += row.r; else if (row.r < 0) lossR += Math.abs(row.r);
    return { closedAt: row.trade.closedAt, equityR };
  });
  const robotWins = robotReturns.filter(row => classifyTradeOutcome(row.r) === "win").length;
  const robotBreakeven = robotReturns.filter(row => classifyTradeOutcome(row.r) === "breakeven").length;
  const robotLosses = robotReturns.filter(row => classifyTradeOutcome(row.r) === "loss").length;
  const robotDecisive = robotWins + robotLosses;
  return {
    closed: closed.length, wins, breakeven, losses, winRate: decisive ? 100 * wins / decisive : null,
    netPct: closed.reduce((sum, trade) => sum + (Number(trade.pnlPct) || 0), 0), open: rows.filter(trade => trade.status === "OPEN").length,
    robot: {
      total: robotTrades.length, open: robotTrades.filter(trade => trade.status === "OPEN").length,
      closed: robotClosed.length, manualClosed: robotManualClosed, controlClosed: robotControlClosed,
      wins: robotWins, breakeven: robotBreakeven, losses: robotLosses,
      winRate: robotDecisive ? 100 * robotWins / robotDecisive : null,
      averageR: robotReturns.length ? equityR / robotReturns.length : null,
      profitFactor: lossR ? gainR / lossR : gainR ? Infinity : null, maxDrawdownR, equityCurve,
    },
  };
}

export function reconcileBackgroundPaperTrades(trades, events) {
  const rows = Array.isArray(trades) ? [...trades] : [];
  let changed = false;
  const locate = event => rows.find(trade => trade.id === event.sourceId) || rows.find(trade => trade.automatic === true
    && trade.symbol === event.symbol && trade.interval === event.interval && trade.side?.toLowerCase() === event.side
    && Number(String(trade.signalId || "").split(":")[2]) === Number(event.signalAt));
  const makeTrade = event => {
    const entry = Number(event.entry), stop = Number(event.stop), initialRisk = Number(event.initialRisk) || Math.abs(entry - stop);
    return {
      id: event.sourceId || `background:${event.symbol}:${event.interval}:${event.signalAt}:${event.side}`,
      symbol: event.symbol, description: event.symbol, assetClass: "Crypto", side: event.side.toUpperCase(),
      entry, stop, target: Number(event.target), interval: event.interval, risk: initialRisk,
      initialStop: Number(event.initialStop) || stop, initialRisk,
      atrAtEntry: Number(event.atrAtEntry) || initialRisk / (Number(event.stopAtrMultiple) || DEFAULT_MODEL.stopAtrMultiple),
      stopAtrMultiple: Number(event.stopAtrMultiple) || DEFAULT_MODEL.stopAtrMultiple,
      bestPrice: Number(event.bestPrice) || entry, stopStage: event.stopStage || "INITIAL",
      signalId: `${event.symbol}:${event.interval}:${event.signalAt}:${event.side}:background`,
      signalType: event.source === "browser" ? "existing paper position" : "background replay",
      automatic: event.source !== "browser", learningKey: "", marketContext: event.marketContext || null,
      openedAt: new Date(Number(event.openedAt)).toISOString(), status: "OPEN", exit: null, closedAt: null, pnlR: null, pnlPct: null, exitReason: null,
    };
  };
  for (const event of [...(Array.isArray(events) ? events : [])].sort((a, b) => Number(a.time) - Number(b.time))) {
    if (!["ENTRY", "TAKE_PROFIT", "STOP_LOSS", "KILL_SWITCH"].includes(event.type) || !event.sourceId) continue;
    let trade = locate(event);
    if (event.type === "ENTRY") {
      if (!trade && [event.entry, event.stop, event.target].every(value => Number.isFinite(Number(value)))) { trade = makeTrade(event); rows.push(trade); changed = true; }
      continue;
    }
    if (!trade && [event.entry, event.stop, event.target].every(value => Number.isFinite(Number(value)))) { trade = makeTrade(event); rows.push(trade); changed = true; }
    if (!trade || trade.status !== "OPEN") continue;
    const exit = Number(event.exit), entry = Number(trade.entry), risk = initialRiskFor(trade);
    if (![exit, entry, risk].every(Number.isFinite) || risk <= 0) continue;
    const result = paperPnl(trade, exit);
    const pnlPct = event.pnlPct !== null && Number.isFinite(Number(event.pnlPct)) ? Number(event.pnlPct) : result.pnlPct;
    const pnlR = event.pnlR !== null && Number.isFinite(Number(event.pnlR)) ? Number(event.pnlR) : result.pnlR;
    const stopReason = ["STOP LOSS", "BREAKEVEN STOP", "TRAILING STOP"].includes(event.exitReason)
      ? event.exitReason : paperStopExitReason(pnlR, event.stopStage || trade.stopStage);
    Object.assign(trade, {
      exit, closedAt: new Date(Number(event.time)).toISOString(), status: "CLOSED",
      pnlPct, pnlR,
      exitReason: event.type === "TAKE_PROFIT" ? "TAKE PROFIT" : event.type === "KILL_SWITCH" ? "KILL SWITCH" : stopReason,
    });
    changed = true;
  }
  return { trades: rows, changed };
}

export function indicatorSeries(rows, interval, model = timeframeModel(interval)) {
  const bars = normalizeBars(rows, interval);
  if (!bars.length) return [];
  const features = featuresFor(bars, [], interval, higherTimeframeFor(interval), model.fast, model.slow, model);
  return bars.map((bar, index) => ({
    time: Math.floor(bar.time / 1000), close: bar.close,
    emaFast: features.fast[index], emaSlow: features.slow[index],
    bollingerMiddle: features.bollinger.middle[index], bollingerUpper: features.bollinger.upper[index], bollingerLower: features.bollinger.lower[index],
    vwap: features.vwap[index], rsi: features.rsi[index], atr: features.atr[index],
  }));
}

export function learnGracexFeedback(trades = []) {
  const eligible = (Array.isArray(trades) ? trades : []).filter(trade => trade?.automatic === true && trade.status === "CLOSED"
    && !["MANUAL CLOSE", "KILL SWITCH"].includes(trade.exitReason) && trade.marketContext && Number.isFinite(tradeResultR(trade)));
  const groups = new Map();
  for (const trade of eligible) {
    const context = trade.marketContext, interval = TIMEFRAME_PROFILES[trade.interval] ? trade.interval : "15m";
    const volatility = context.volatilityAtrPct === null || context.volatilityAtrPct === undefined ? Number.NaN : Number(context.volatilityAtrPct);
    const strength = context.trendStrength === null || context.trendStrength === undefined ? Number.NaN : Number(context.trendStrength);
    const volatilityBand = !Number.isFinite(volatility) ? "unknown" : volatility < 0.35 ? "quiet" : volatility > 1.5 ? "fast" : "normal";
    const trendBand = !Number.isFinite(strength) ? "unknown" : strength < 0.3 ? "choppy" : strength >= 0.55 ? "strong" : "balanced";
    const key = `${interval}:${volatilityBand}:${trendBand}`;
    if (!groups.has(key)) groups.set(key, { interval, volatilityBand, trendBand, wins: 0, losses: 0, sumR: 0 });
    const group = groups.get(key), resultR = tradeResultR(trade);
    const outcome = classifyTradeOutcome(resultR);
    if (outcome === "win") group.wins++;
    else if (outcome === "loss") group.losses++;
    group.sumR += resultR;
  }
  const regimes = [...groups.values()].map(group => {
    const count = group.wins + group.losses, posteriorWinRate = (group.wins + 2) / (count + 4);
    return { ...group, count, posteriorWinRate, weight: Math.max(0.75, Math.min(1.25, 1 + (posteriorWinRate - 0.5) * 0.5)) };
  });
  const byTimeframe = Object.fromEntries(TIMEFRAME_PROFILES && Object.keys(TIMEFRAME_PROFILES).map(interval => {
    const rows = eligible.filter(trade => trade.interval === interval);
    const wins = rows.filter(trade => classifyTradeOutcome(tradeResultR(trade)) === "win").length;
    const losses = rows.filter(trade => classifyTradeOutcome(tradeResultR(trade)) === "loss").length;
    const rate = (wins + 2) / (wins + losses + 4);
    return [interval, { count: rows.length, weight: Math.max(0.75, Math.min(1.25, 1 + (rate - 0.5) * 0.5)), adjustment: rows.length >= 3 ? Math.max(-8, Math.min(8, (rate - 0.5) * 24)) : 0 }];
  }));
  return { trades: eligible.length, byTimeframe, regimes };
}

export function strategyBrief(analysis, consensus, interval = "15m", feedback = null) {
  const readout = analysis?.readout, quality = readout?.quality;
  const side = ["long", "short"].includes(consensus?.side) ? consensus.side : "none";
  const aligned = Number(consensus?.aligned) || 0, total = Number(consensus?.total) || SCAN_INTERVALS.length;
  const selected = Number(readout?.confluence?.selected) || 0, confirmations = Number(readout?.confluence?.aligned) || 0;
  const higherAligned = side !== "none" && readout?.indicators?.higher?.toLowerCase().includes(side === "long" ? "bullish" : "bearish");
  const indicatorScore = selected ? confirmations / selected : 0.5;
  const trendScore = Math.max(0, Math.min(1, Number(quality?.efficiency) || 0));
  const learned = feedback?.byTimeframe?.[interval];
  const confidence = Math.max(0, Math.min(100, Math.round(15 + indicatorScore * 24 + trendScore * 18
    + (higherAligned ? 16 : 0) + (total ? aligned / total * 25 : 0) + (learned?.adjustment || 0))));
  const sideText = side === "long" ? "Bullish" : side === "short" ? "Bearish" : "Stand Aside";
  const line1 = `${sideText}${side === "none" ? "" : " Setup"} · ${aligned}/${total} Match`;
  const last = analysis?.lastClosedBar, invalidation = analysis?.plan?.stop
    || (side === "long" ? last?.low : side === "short" ? last?.high : null);
  const invalidationPrice = invalidation === null || invalidation === undefined ? Number.NaN : Number(invalidation);
  const momentum = readout?.indicators?.macd?.split(" · ")[0] || "momentum unavailable";
  const structure = readout?.bias ? `${readout.bias} structure` : "structure unavailable";
  const higher = readout?.indicators?.higher || "higher-timeframe context unavailable";
  const invalidationText = Number.isFinite(invalidationPrice) ? `invalidation ${invalidationPrice.toPrecision(6)}` : "invalidation level pending";
  const line2 = `${structure} · ${momentum} momentum · ${higher} · ${invalidationText}`;
  const posture = side === "none" ? `GRACEX is standing aside: ${quality?.reason || consensus?.reason || "confluence is incomplete"} on ${interval}`
    : confidence >= 72 ? `GRACEX is actively hunting: aligned ${interval} structure with ${aligned}/${total} timeframe confirmation`
      : `GRACEX is mapping the setup: ${confidence}/100 conviction on ${interval}`;
  return { side, confidence, line1, line2, posture, isCalibratedProbability: false, learnedTrades: learned?.count || 0 };
}

export const GRACEX = Object.freeze({
  name: "GRACEX", analyze: analyzeMarket, modelFor: timeframeModel, inspect: inspectLatestSetup, replay: replayPaperSignals,
  plan: buildPlan, automaticPlan: automaticPaperPlan, combineTimeframes: combineTimeframeSignals,
  canEnter: canAutoPaperEnter, manageTrade: managePaperTrade, riskBudget: paperRiskBudget,
  dailyLossGuard: dailyPaperLossGuard, summarize: summarizeJournal, learn: learnStrategy,
  learnFeedback: learnGracexFeedback, strategyBrief, indicatorSeries,
  closedBars, candleHistoryCoverage, quoteAgeSeconds, quoteMidpoint, quoteIsFresh, higherTimeframeFor, liveCandleBars,
  autoPaperSignalSide, unifiedAutoPaperSide, paperExit, paperUnrealizedR, paperCooldownUntil,
  resolvePrimarySignalState, reconcileBackgroundPaperTrades, paperPnl, tradeResultR, classifyTradeOutcome,
  paperStopExitReason, initialRiskFor,
});
