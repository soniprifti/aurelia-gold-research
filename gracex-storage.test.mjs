import assert from "node:assert/strict";
import test from "node:test";
import { STORAGE_SUFFIXES, inspectStorage, stageStorageMigration } from "./gracex-storage.mjs";

function fixture(values = {}) {
  const map = new Map(Object.entries(values));
  return { map, getItem: k => map.has(k) ? map.get(k) : null,
    setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) };
}

test("copies all 13 discovered keys without changing original bytes", () => {
  const original = Object.fromEntries(STORAGE_SUFFIXES.map((s, i) => [`aurelia.${s}`, i === 0 ? "" : `value-${i}`]));
  const s = fixture(original);
  assert.equal(STORAGE_SUFFIXES.length, 13);
  assert.equal(stageStorageMigration(s).copied, 13);
  for (const [key, value] of Object.entries(original)) {
    assert.equal(s.getItem(key), value);
    assert.equal(s.getItem(key.replace("aurelia.", "gracex.")), value);
  }
});

test("idempotent repeated migration", () => {
  const s = fixture({ "aurelia.killSwitch.v1": "true" });
  assert.equal(stageStorageMigration(s).copied, 1);
  assert.equal(stageStorageMigration(s).copied, 0);
  assert.equal(s.getItem("gracex.killSwitch.v1"), "true");
});

test("conflicting kill switch aborts before any writes", () => {
  const s = fixture({ "aurelia.killSwitch.v1": "true", "gracex.killSwitch.v1": "false", "aurelia.paperTrades.v1": "[]" });
  const before = [...s.map];
  assert.equal(stageStorageMigration(s).reason, "conflict");
  assert.deepEqual([...s.map], before);
});

test("existing current-only values preserved, absent keys not fabricated", () => {
  const s = fixture({ "gracex.paperRisk.v1": "{}" });
  assert.equal(stageStorageMigration(s).copied, 0);
  assert.equal(s.map.size, 1);
});

test("write failure rolls back staged copies and leaves legacy values", () => {
  const s = fixture({ "aurelia.signalAlerts.v1": "true", "aurelia.paperJournalToken.v1": "secret-fixture" });
  const before = [...s.map];
  const set = s.setItem;
  s.setItem = (k, v) => { if (k.includes("paperJournalToken")) throw Error("quota"); set(k, v); };
  assert.deepEqual(stageStorageMigration(s), { ok: false, reason: "copy-failed", rollbackComplete: true });
  assert.deepEqual([...s.map], before);
});

test("inspection does not disclose journal or token values", () => {
  const s = fixture({ "aurelia.paperJournalToken.v1": "secret-fixture", "aurelia.paperTrades.v1": "private-fixture" });
  const report = JSON.stringify(inspectStorage(s));
  assert.ok(!report.includes("secret-fixture"));
  assert.ok(!report.includes("private-fixture"));
});

test("rollback reports failure without touching original data", () => {
  const s = fixture({ "aurelia.signalAlerts.v1": "true", "aurelia.paperJournalToken.v1": "fixture" });
  const set = s.setItem;
  s.setItem = (k, v) => { if (k.includes("paperJournalToken")) throw Error("quota"); set(k, v); };
  s.removeItem = () => { throw Error("blocked"); };
  assert.equal(stageStorageMigration(s).rollbackComplete, false);
  assert.equal(s.getItem("aurelia.signalAlerts.v1"), "true");
});

test("unrelated origin data is not touched", () => {
  const s = fixture({ "another.app": "keep", "aurelia.unknown": "keep", "aurelia.signalMode.v1": "strict" });
  assert.equal(stageStorageMigration(s).ok, true);
  assert.equal(s.getItem("another.app"), "keep");
  assert.equal(s.getItem("aurelia.unknown"), "keep");
});

import { storageKey, activateStorageMigration, NAMESPACE_MARKER } from "./gracex-storage.mjs";

test("legacy namespace remains the default until explicit activation", () => {
  const s = fixture({ "aurelia.killSwitch.v1": "true" });
  assert.equal(storageKey("killSwitch.v1", s), "aurelia.killSwitch.v1");
  assert.equal(activateStorageMigration(s).ok, true);
  assert.equal(storageKey("killSwitch.v1", s), "gracex.killSwitch.v1");
  assert.equal(s.getItem("gracex.killSwitch.v1"), "true");
  assert.equal(s.getItem("aurelia.killSwitch.v1"), "true");
  assert.equal(activateStorageMigration(s).alreadyActive, true);
});

test("conflicting values cannot activate namespace", () => {
  const s = fixture({ "aurelia.killSwitch.v1": "true", "gracex.killSwitch.v1": "false" });
  assert.equal(activateStorageMigration(s).ok, false);
  assert.equal(s.getItem(NAMESPACE_MARKER), null);
  assert.equal(storageKey("killSwitch.v1", s), "aurelia.killSwitch.v1");
});

test("marker write failure does not switch namespace", () => {
  const s = fixture({ "aurelia.paperTrades.v1": "[]" });
  const set = s.setItem;
  s.setItem = (k,v) => { if (k === NAMESPACE_MARKER) throw Error("blocked"); set(k,v); };
  assert.equal(activateStorageMigration(s).ok, false);
  assert.equal(storageKey("paperTrades.v1", s), "aurelia.paperTrades.v1");
  assert.equal(s.getItem("aurelia.paperTrades.v1"), "[]");
});
