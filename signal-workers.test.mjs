import assert from "node:assert/strict";
import test from "node:test";
import {
  computeWorkerConsensus, performanceWeight, resolveWorkerConsensus, WORKER_MODELS,
} from "./signal-workers.mjs";

function risingBars(count, step, now = Date.UTC(2027, 0, 1)) {
  return Array.from({ length: count }, (_, index) => {
    const close = 100 + index + 0.01 * index * index;
    const openTime = Date.UTC(2026, 0, 1) + index * step;
    return {
      openTime, open: close - 0.2, high: close + 1, low: close - 1, close,
      isOpen: openTime + step > now,
    };
  });
}

test("worker pool has 50 anonymous model variations and includes the five-minute baseline", () => {
  assert.equal(WORKER_MODELS.length, 50);
  assert.ok(WORKER_MODELS.some(model => model.fast === 8 && model.slow === 34
    && model.useMacd && !model.useRsi && model.useHigherTimeframe && !model.useBollinger));
});

test("performance weighting discounts weak results and rewards better held-out results", () => {
  const trades = values => values.map((pnlR, index) => ({ status: "CLOSED", pnlR, closedAt: index + 1 }));
  const untested = performanceWeight(trades([1, -1]));
  const losing = performanceWeight(trades([-1, -1, -1, -1]));
  const winning = performanceWeight(trades([1, 1, 1, 1]));
  assert.equal(untested.weight, 0.5);
  assert.ok(losing.weight < winning.weight);
  assert.ok(winning.weight <= 2);
});

test("a side needs strictly more than half of all ready weighted votes", () => {
  const exactHalf = Array.from({ length: 50 }, (_, index) => ({
    status: "ready", side: index < 25 ? "long" : "none", weight: 1,
  }));
  assert.equal(resolveWorkerConsensus(exactHalf).side, "none");
  exactHalf[25].side = "long";
  const result = resolveWorkerConsensus(exactHalf);
  assert.equal(result.side, "long");
  assert.equal(result.longShare, 0.52);
});

test("stronger voters can determine the majority while all signals remain paper-only", () => {
  const result = resolveWorkerConsensus([
    { status: "ready", side: "long", weight: 2 },
    { status: "ready", side: "long", weight: 2 },
    { status: "ready", side: "short", weight: 1 },
    { status: "ready", side: "none", weight: 0.5 },
  ]);
  assert.equal(result.side, "long");
  assert.equal(result.longShare, 4 / 5.5);
  assert.equal(result.status, "ready");
});

test("five-minute consensus reports a direction only after closed-candle evaluation", () => {
  const now = Date.UTC(2027, 0, 1);
  const base = risingBars(300, 5 * 60_000, now);
  const higher = risingBars(100, 15 * 60_000, now);
  const result = computeWorkerConsensus(base, higher, now);
  assert.equal(result.status, "ready");
  assert.equal(result.workerCount, 50);
  assert.equal(result.readyCount, 50);
  assert.equal(result.side, "long");
  assert.ok(result.longShare > 0.5);
  assert.ok(result.workers.every(worker => !Object.hasOwn(worker, "name")));
});
