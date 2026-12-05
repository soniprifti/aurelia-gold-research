const INTERVAL_MS = Object.freeze({ "1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000 });
const HIGHER_INTERVAL = Object.freeze({ "1m": "5m", "5m": "15m", "15m": "1h", "1h": "4h", "4h": "1d" });
const FAST_PERIODS = [5, 8, 13];
const SLOW_PERIODS = [21, 34, 55];
const STOP_MULTIPLES = [1, 1.5, 2, 2.5];
const REWARD_RISKS = [2, 2.5];
export const ROUND_TRIP_COST_PCT = 0.1;
const BREAK_EVEN_TRIGGER_R = 1;
const TRAIL_TRIGGER_R = 1.5;
const TRAIL_ATR_MULTIPLE = 1.5;

export const DEFAULT_MODEL = Object.freeze({
  fast: 8, slow: 34, stopAtrMultiple: 1.5, rewardRisk: 2,
  useMacd: true, useRsi: false, useHigherTimeframe: true, useBollinger: false,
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
    && [model.useMacd, model.useRsi, model.useHigherTimeframe, model.useBollinger].every(value => typeof value === "boolean"));
}

export function recoveryDelay(attempt) {
  const delays = [5_000, 15_000, 30_000, 60_000, 120_000];
  return delays[Math.min(delays.length - 1, Math.max(0, Math.floor(Number(attempt) || 0)))];
}

export function modelKey(symbol, interval, model) {
  if (!validModel(model)) return "";
  return [symbol, interval, model.fast, model.slow, model.stopAtrMultiple, model.rewardRisk,
    Number(model.useMacd), Number(model.useRsi), Number(model.useHigherTimeframe), Number(model.useBollinger)].join(":");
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
    return { time, closeTime: time + duration, open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close) };
  }).filter(row => Object.values(row).every(Number.isFinite) && row.closeTime <= Date.now() && row.open > 0 && row.high > 0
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

function featuresFor(bars, higher, interval, higherInterval, fast, slow) {
  const close = bars.map(row => row.close);
  const macdFast = ema(close, 12), macdSlow = ema(close, 26);
  const macdLine = macdFast.map((value, i) => value - macdSlow[i]);
  const macdSignal = ema(macdLine, 9), bollinger = bands(close);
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
    rsi: rsi(close), bollinger,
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
  const aligned = [
    model.useMacd && macdDirection === bias,
    model.useRsi && rsiDirection === bias,
    model.useHigherTimeframe && higherDirection === bias,
    model.useBollinger && bollingerDirection === bias,
  ].filter(Boolean).length;
  const selected = [model.useMacd, model.useRsi, model.useHigherTimeframe, model.useBollinger].filter(Boolean).length;
  const minimum = trendConfirmationMinimum(selected);
  const quality = marketQualityAt(bars, features, index);
  const higherAligned = higherDirection === bias;
  const side = bias !== "neutral" && aligned >= minimum && higherAligned && quality.passed
    ? bias === "bullish" ? "long" : "short" : "none";
  const filterReason = !quality.passed ? quality.reason : !higherAligned ? "higher-timeframe direction does not align" : "";
  return { side, bias, aligned, selected, minimum, higherDirection, macdDirection, rsiDirection, bollingerDirection, quality, filterReason };
}

export function inspectLatestSetup(baseRows, higherRows, model = DEFAULT_MODEL, interval = "15m", higherInterval) {
  const selected = validModel(model) ? model : DEFAULT_MODEL;
  const higherTimeframe = higherInterval || HIGHER_INTERVAL[interval];
  const bars = normalizeBars(baseRows, interval), higher = normalizeBars(higherRows, higherTimeframe);
  if (bars.length < 40 || higher.length < 20) return null;
  const features = featuresFor(bars, higher, interval, higherTimeframe, selected.fast, selected.slow);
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
    ...DEFAULT_MODEL, ...indicators,
    stopAtrMultiple: Number(options.stopAtrMultiple) || DEFAULT_MODEL.stopAtrMultiple,
    rewardRisk: Math.max(2, Number(options.rewardRisk) || DEFAULT_MODEL.rewardRisk),
  };
  const model = validModel(options.model) ? options.model : fallbackModel;
  const mode = options.signalMode === "strict" ? "strict" : "trend";
  const costPct = Number.isFinite(Number(options.roundTripCostPct)) && Number(options.roundTripCostPct) >= 0
    ? Number(options.roundTripCostPct) : ROUND_TRIP_COST_PCT;
  const maxOpenPositions = Math.max(1, Math.floor(Number(options.maxOpenPositions) || 100));
  const cooldownValue = Number(options.cooldownBars);
  const cooldownBars = Number.isFinite(cooldownValue) ? Math.max(0, Math.min(100, Math.floor(cooldownValue))) : 3;
  let cooldownUntil = Number.isFinite(Number(options.cooldownUntil)) ? Math.max(0, Number(options.cooldownUntil)) : 0;
  const features = featuresFor(bars, higher, interval, higherInterval, model.fast, model.slow);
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
  const cooling = time => time < cooldownUntil;
  const signalAtIndex = index => {
    if (blockedSignalTimes.has(bars[index].time)) return null;
    if (mode === "strict") return signalAt(features, index, model);
    const trend = trendConfirmationAt(bars, features, index, model);
    if (trend.side === "none" || index < 1) return null;
    const current = bars[index], previous = bars[index - 1];
    return trend.side === "long" && current.close > previous.high
      || trend.side === "short" && current.close < previous.low ? trend.side : null;
  };
  const closeTrade = (trade, price, reason, bar) => {
    const direction = trade.side === "long" ? 1 : -1;
    const grossPct = 100 * direction * (price - trade.entry) / trade.entry;
    const costR = costPct / 100 * trade.entry / trade.risk;
    trade.exit = price;
    trade.closedAt = bar.closeTime;
    trade.exitReason = reason;
    trade.pnlPct = grossPct - costPct;
    trade.pnlR = direction * (price - trade.entry) / trade.risk - costR;
    trade.status = "CLOSED";
    trade.result = trade.pnlR > 0 ? "WIN" : trade.pnlR < 0 ? "LOSS" : "FLAT";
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
      if (!stopHit && !targetHit) {
        const updated = advanceTrailingStop(trade, direction > 0 ? bar.high : bar.low, costPct);
        if (updated) Object.assign(trade, updated);
        continue;
      }
      const exit = stopHit
        ? direction > 0 ? Math.min(bar.open, trade.stop) : Math.max(bar.open, trade.stop)
        : direction > 0 ? Math.max(bar.open, trade.target) : Math.min(bar.open, trade.target);
      closeTrade(trade, exit, stopHit ? "STOP LOSS" : "TAKE PROFIT", bar);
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
  const wins = closed.filter(trade => trade.pnlR > 0).length;
  const losses = closed.filter(trade => trade.pnlR < 0).length;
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
    status: "ready", mode, bars: bars.length, higherBars: higher.length, cooldownBars, cooldownUntil,
    startAt: bars[0].time, endAt: bars.at(-1).closeTime, costPct, trades, signals,
    openPositions: open.map(({ side, signalAt, openedAt, entry, stop, target, risk, initialStop, initialRisk, atrAtEntry, stopAtrMultiple, bestPrice, stopStage, source, sourceId }) => ({
      side, signalAt, openedAt, entry, stop, target, risk, initialStop, initialRisk,
      atrAtEntry, stopAtrMultiple, bestPrice, stopStage, source, sourceId,
    })),
    pending: pending ? {
      side: pending.side,
      signalAt: pending.index === null ? pending.signalAt : bars[pending.index].time,
      risk: Number.isFinite(pending.risk) && pending.risk > 0 ? pending.risk : null,
    } : null,
    summary: {
      total: trades.length, closed: closed.length, open: open.length, wins, losses,
      flats: closed.length - wins - losses,
      winRate: closed.length ? 100 * wins / closed.length : null,
      winRate95: wilsonInterval(wins, closed.length),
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
      if (stopHit) closePosition(position.side === "long" ? Math.min(bar.open, position.stop) : Math.max(bar.open, position.stop), "stop");
      else if (targetHit) closePosition(position.side === "long" ? Math.max(bar.open, position.target) : Math.min(bar.open, position.target), "target");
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
        bestPrice: entry, stopStage: "INITIAL",
      };
    }
  }
  if (position && end > start) closePosition(bars[end - 1].close, "window_end");
  return trades;
}

function metrics(trades) {
  const net = trades.map(trade => trade.netR);
  let equity = 0, peak = 0, maxDrawdownR = 0, wins = 0, gain = 0, loss = 0;
  for (const value of net) {
    equity += value;
    peak = Math.max(peak, equity);
    maxDrawdownR = Math.max(maxDrawdownR, peak - equity);
    if (value > 0) { wins++; gain += value; }
    else if (value < 0) loss += Math.abs(value);
  }
  const expectancyR = net.length ? equity / net.length : null;
  return {
    trades: net.length, wins, winRate: net.length ? wins / net.length : null,
    totalR: equity, expectancyR, maxDrawdownR,
    profitFactor: loss ? gain / loss : gain ? Infinity : null,
    score: expectancyR === null ? Number.NEGATIVE_INFINITY : expectancyR - 0.1 * maxDrawdownR / Math.sqrt(net.length),
  };
}

function candidateGrid(indicators) {
  const rows = [];
  for (const fast of FAST_PERIODS) for (const slow of SLOW_PERIODS) {
    if (fast >= slow) continue;
    for (const stopAtrMultiple of STOP_MULTIPLES) for (const rewardRisk of REWARD_RISKS) {
      rows.push({ fast, slow, stopAtrMultiple, rewardRisk, ...indicators });
    }
  }
  return rows;
}

function sameModel(a, b) {
  return a.fast === b.fast && a.slow === b.slow && a.stopAtrMultiple === b.stopAtrMultiple
    && a.rewardRisk === b.rewardRisk && a.useMacd === b.useMacd && a.useRsi === b.useRsi
    && a.useHigherTimeframe === b.useHigherTimeframe && a.useBollinger === b.useBollinger;
}

function normalizedIndicators(indicators = {}) {
  return {
    useMacd: indicators.useMacd !== false,
    useRsi: indicators.useRsi === true,
    useHigherTimeframe: indicators.useHigherTimeframe !== false,
    useBollinger: indicators.useBollinger === true,
  };
}

function paperFeedback(trades, key) {
  const rows = (Array.isArray(trades) ? trades : []).filter(row => row?.status === "CLOSED" && row.learningKey === key);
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
    if (!cache.has(key)) cache.set(key, featuresFor(bars, higher, interval, higherInterval, model.fast, model.slow));
    return cache.get(key);
  };
  const evaluate = (model, window) => metrics(simulate(bars, features(model), model, ...window));
  const baseline = { ...DEFAULT_MODEL, ...indicators };
  const baselineTrain = evaluate(baseline, splits.train);
  const baselineValidation = evaluate(baseline, splits.validation);
  const baselineTest = evaluate(baseline, splits.test);
  const ranked = candidateGrid(indicators).map(params => ({ params, train: evaluate(params, splits.train) }))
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
