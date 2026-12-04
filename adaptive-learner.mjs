const INTERVAL_MS = Object.freeze({ "1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000 });
const HIGHER_INTERVAL = Object.freeze({ "1m": "5m", "5m": "15m", "15m": "1h", "1h": "4h", "4h": "1d" });
const FAST_PERIODS = [5, 8, 13];
const SLOW_PERIODS = [21, 34, 55];
const STOP_MULTIPLES = [1, 1.5, 2, 2.5];
const REWARD_RISKS = [1, 1.5, 2, 2.5];
const ROUND_TRIP_COST_PCT = 0.1;

export const DEFAULT_MODEL = Object.freeze({
  fast: 8, slow: 34, stopAtrMultiple: 1.5, rewardRisk: 2,
  useMacd: true, useRsi: false, useHigherTimeframe: true, useBollinger: false,
});

export function validModel(model) {
  return Boolean(model && Number.isInteger(model.fast) && Number.isInteger(model.slow)
    && model.fast >= 3 && model.slow > model.fast && model.slow <= 100
    && Number.isFinite(model.stopAtrMultiple) && model.stopAtrMultiple >= 0.5 && model.stopAtrMultiple <= 5
    && Number.isFinite(model.rewardRisk) && model.rewardRisk >= 0.5 && model.rewardRisk <= 5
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

function normalizeBars(rows, interval) {
  const duration = INTERVAL_MS[interval];
  if (!duration || !Array.isArray(rows)) return [];
  return rows.filter(row => row && row.isOpen !== true).map(row => {
    const time = Date.parse(row.openTime ?? row.time);
    return { time, closeTime: time + duration, open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close) };
  }).filter(row => Object.values(row).every(Number.isFinite) && row.open > 0 && row.high > 0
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
    close, fast: ema(close, fast), slow: ema(close, slow), atr: atr(bars), higherEma, higherIndex,
    macdHistogram: macdLine.map((value, i) => value - macdSignal[i]),
    rsi: rsi(close), bollinger,
  };
}

function signalAt(features, index, model) {
  if (index < 1 || !Number.isFinite(features.fast[index]) || !Number.isFinite(features.slow[index])) return null;
  const up = features.fast[index - 1] <= features.slow[index - 1] && features.fast[index] > features.slow[index];
  const down = features.fast[index - 1] >= features.slow[index - 1] && features.fast[index] < features.slow[index];
  if (!up && !down) return null;
  const long = up, close = features.close[index];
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
  const higherDirection = h > 0 ? features.higherEma[h] > features.higherEma[h - 1] ? "bullish" : "bearish" : "unavailable";
  const macdDirection = features.macdHistogram[index] > 0 ? "bullish" : features.macdHistogram[index] < 0 ? "bearish" : "neutral";
  const rsiValue = features.rsi[index];
  const rsiDirection = rsiValue >= 50 && rsiValue < 70 ? "bullish" : rsiValue <= 50 && rsiValue > 30 ? "bearish" : "neutral";
  const band = features.bollinger;
  const close = bars[index].close;
  const bollingerDirection = close >= band.middle[index] && close <= band.upper[index] ? "bullish"
    : close <= band.middle[index] && close >= band.lower[index] ? "bearish" : "extended";
  const bias = features.fast[index] > features.slow[index] ? "bullish" : features.fast[index] < features.slow[index] ? "bearish" : "neutral";
  const active = [selected.useMacd && macdDirection === bias, selected.useRsi && rsiDirection === bias,
    selected.useHigherTimeframe && higherDirection === bias, selected.useBollinger && bollingerDirection === bias].filter(Boolean).length;
  const required = [selected.useMacd, selected.useRsi, selected.useHigherTimeframe, selected.useBollinger].filter(Boolean).length;
  const allAligned = active === required && bias !== "neutral";
  return {
    signalSide: signalAt(features, index, selected) || "none",
    watchSide: allAligned ? (bias === "bullish" ? "long" : "short") : "none",
    bias, atr: features.atr[index],
    lastClosedBar: bars[index], indicators: {
      ema: `EMA ${selected.fast}/${selected.slow} ${bias}`,
      macd: `${macdDirection} · ${features.macdHistogram[index].toPrecision(4)}`,
      rsi: `RSI ${Number.isFinite(rsiValue) ? rsiValue.toFixed(1) : "—"} · ${rsiDirection}`,
      higher: `Higher-timeframe ${higherDirection}`,
      bollinger: `Bollinger ${bollingerDirection}`,
    },
    confluence: { aligned: active, selected: required, allAligned },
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
        const nextSignal = signalAt(features, i, model);
        if (nextSignal && nextSignal !== position.side) closePosition(bar.close, "reverse");
      }
    }
    if (!position && i + 1 < end) {
      const side = signalAt(features, i, model), risk = features.atr[i] * model.stopAtrMultiple;
      if (!side || !Number.isFinite(risk) || risk <= 0) continue;
      const entry = bars[i + 1].open, direction = side === "long" ? 1 : -1;
      const stop = entry - direction * risk, target = entry + direction * risk * model.rewardRisk;
      if (stop > 0 && target > 0) position = { side, entry, risk, stop, target };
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
