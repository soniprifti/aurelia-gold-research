import { DEFAULT_MODEL, inspectLatestSetup, replayPaperSignals } from "./adaptive-learner.mjs?v=shared-replay-exports";

const BASE_INTERVAL = "5m";
const HIGHER_INTERVAL = "15m";
const BASE_DURATION = 5 * 60_000;
const FILTERS = Object.freeze([
  { useMacd: true, useRsi: false, useHigherTimeframe: true, useBollinger: false },
  { useMacd: false, useRsi: false, useHigherTimeframe: true, useBollinger: false },
  { useMacd: true, useRsi: true, useHigherTimeframe: true, useBollinger: false },
  { useMacd: true, useRsi: false, useHigherTimeframe: true, useBollinger: true },
  { useMacd: true, useRsi: true, useHigherTimeframe: true, useBollinger: true },
]);
const EMA_PAIRS = Object.freeze([
  [5, 21], [5, 34], [5, 55], [8, 21], [8, 34],
  [8, 55], [13, 34], [13, 55], [21, 55], [21, 89],
]);

export const WORKER_MODELS = Object.freeze(EMA_PAIRS.flatMap(([fast, slow]) => FILTERS.map(filters => Object.freeze({
  ...DEFAULT_MODEL, ...filters, fast, slow, stopAtrMultiple: 1.5, rewardRisk: 2,
}))));

function timeOf(row) {
  const value = row?.openTime ?? row?.time;
  return typeof value === "number" ? value : Date.parse(value);
}

function closedBaseTimes(rows, now = Date.now()) {
  return (Array.isArray(rows) ? rows : [])
    .filter(row => row && row.isOpen !== true)
    .map(row => timeOf(row))
    .filter(time => Number.isFinite(time) && time + BASE_DURATION <= now)
    .sort((a, b) => a - b);
}

export function performanceWeight(trades) {
  const closed = (Array.isArray(trades) ? trades : [])
    .filter(trade => trade?.status === "CLOSED" && Number.isFinite(Number(trade.pnlR)))
    .sort((a, b) => Number(a.closedAt) - Number(b.closedAt));
  if (closed.length < 3) return { weight: 0.5, samples: closed.length, score: null };

  let equity = 0, peak = 0, maxDrawdown = 0;
  for (const trade of closed) {
    equity += Number(trade.pnlR);
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, peak - equity);
  }
  const score = equity / closed.length - 0.1 * maxDrawdown / Math.sqrt(closed.length);
  return { weight: Math.max(0.25, Math.min(2, 1 + 0.5 * score)), samples: closed.length, score };
}

export function resolveWorkerConsensus(workers) {
  const ready = (Array.isArray(workers) ? workers : [])
    .filter(worker => worker?.status === "ready" && Number.isFinite(Number(worker.weight)) && Number(worker.weight) > 0);
  const longWeight = ready.filter(worker => worker.side === "long").reduce((sum, worker) => sum + Number(worker.weight), 0);
  const shortWeight = ready.filter(worker => worker.side === "short").reduce((sum, worker) => sum + Number(worker.weight), 0);
  const neutralWeight = ready.filter(worker => !["long", "short"].includes(worker.side)).reduce((sum, worker) => sum + Number(worker.weight), 0);
  const totalWeight = longWeight + shortWeight + neutralWeight;
  const longShare = totalWeight ? longWeight / totalWeight : 0;
  const shortShare = totalWeight ? shortWeight / totalWeight : 0;
  const leadingSide = longShare >= shortShare ? "long" : "short";
  const leadingShare = Math.max(longShare, shortShare);

  return {
    status: ready.length ? "ready" : "insufficient",
    side: longShare > 0.5 ? "long" : shortShare > 0.5 ? "short" : "none",
    workerCount: Array.isArray(workers) ? workers.length : 0,
    readyCount: ready.length,
    longWeight, shortWeight, neutralWeight, totalWeight,
    longShare, shortShare, leadingSide, leadingShare,
  };
}

export function computeWorkerConsensus(baseRows, higherRows, now = Date.now()) {
  const times = closedBaseTimes(baseRows, now);
  if (times.length < 120 || !Array.isArray(higherRows) || higherRows.length < 40) {
    return { ...resolveWorkerConsensus([]), status: "insufficient", workerCount: WORKER_MODELS.length };
  }

  const fromTime = times[Math.floor(times.length * 0.7)];
  const workers = WORKER_MODELS.map(model => {
    try {
      const setup = inspectLatestSetup(baseRows, higherRows, model, BASE_INTERVAL, HIGHER_INTERVAL);
      if (!setup) return { status: "waiting", side: "none", weight: 0, samples: 0 };
      const replay = replayPaperSignals(baseRows, higherRows, {
        interval: BASE_INTERVAL,
        higherInterval: HIGHER_INTERVAL,
        signalMode: "trend",
        model,
        fromTime,
        maxOpenPositions: 1,
      });
      const performance = performanceWeight(replay.status === "ready" ? replay.trades : []);
      return { status: "ready", side: setup.watchSide, ...performance };
    } catch {
      return { status: "error", side: "none", weight: 0, samples: 0 };
    }
  });

  return { ...resolveWorkerConsensus(workers), workers, fromTime };
}
