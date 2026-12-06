import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { MessageChannel } from "node:worker_threads";
import vm from "node:vm";

const source = await readFile(new URL("./sw.js", import.meta.url), "utf8");

function createWorker(visibleClient) {
  const listeners = new Map();
  const notifications = [];
  const self = {
    addEventListener: (name, callback) => listeners.set(name, callback),
    registration: {
      scope: "https://aurelia.example/",
      showNotification: async (...args) => notifications.push(args),
    },
    clients: { matchAll: async () => visibleClient ? [visibleClient] : [], claim: async () => {} },
    skipWaiting: async () => {},
  };
  vm.runInNewContext(source, {
    self, MessageChannel, URL, Response, caches: { keys: async () => [] },
    fetch: globalThis.fetch, setTimeout, clearTimeout,
  });
  return { push: listeners.get("push"), notifications };
}

async function sendPush(worker, payload) {
  let pending;
  worker.push({ data: { json: () => payload }, waitUntil: promise => { pending = promise; } });
  await pending;
}

test("visible page can handle a push without a second system notification", async () => {
  const page = {
    visibilityState: "visible",
    postMessage: (_message, ports) => {
      ports[0].postMessage({ handled: true });
      ports[0].close();
    },
  };
  const worker = createWorker(page);
  await sendPush(worker, { type: "SIGNAL", title: "BTCUSD LONG", body: "Wait for a candle close." });
  assert.equal(worker.notifications.length, 0);
});

test("push falls back to a system notification when no page handles it", async () => {
  const worker = createWorker(null);
  await sendPush(worker, { type: "SIGNAL", title: "BTCUSD LONG", body: "Wait for a candle close.", tag: "aurelia-test" });
  assert.equal(worker.notifications.length, 1);
  assert.equal(worker.notifications[0][0], "BTCUSD LONG");
  assert.equal(worker.notifications[0][1].tag, "aurelia-test");
});


test("GRACEX fallback notification retains the delivery identity", async () => {
  const worker = createWorker(null);
  await sendPush(worker, { type: "SIGNAL", tag: "aurelia-existing-event" });
  assert.equal(worker.notifications.length, 1);
  assert.equal(worker.notifications[0][0], "GRACEX market update");
  assert.equal(worker.notifications[0][1].tag, "aurelia-existing-event");
});

test("existing page message protocol remains compatible", async () => {
  let message;
  const page = {
    visibilityState: "visible",
    postMessage: (value, ports) => {
      message = value;
      ports[0].postMessage({ handled: true });
      ports[0].close();
    },
  };
  const worker = createWorker(page);
  await sendPush(worker, { type: "SIGNAL" });
  assert.equal(message.type, "AURELIA_PUSH");
  assert.equal(worker.notifications.length, 0);
});
