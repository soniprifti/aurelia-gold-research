// Offline preparation only. Do not invoke from the app until all old writers
// are quiesced and the release has been approved. Keep old keys for rollback.
export const STORAGE_SUFFIXES = Object.freeze([
  "signalAlerts.v1", "paperJournalToken.v1", "paperJournalCursor.v1",
  "signalMode.v1", "paperTrades.v1", "selfHealing.v1", "indicators.v1",
  "killSwitch.v1", "favoriteMarkets.v1", "paperRisk.v1", "chartDrawings.v1",
  "chartOverlays.v1", "goldsky.endpoint",
]);

// Return status only, never journal values, tokens, or private settings.
export function inspectStorage(storage) {
  return STORAGE_SUFFIXES.map(suffix => {
    const legacy = storage.getItem(`aurelia.${suffix}`);
    const current = storage.getItem(`gracex.${suffix}`);
    const status = legacy === null ? (current === null ? "absent" : "current-only")
      : current === null ? "copy-needed" : legacy === current ? "identical" : "conflict";
    return { suffix, status };
  });
}

// Explicit invocation only. Abort on conflicts: never pick a winner for risk,
// kill-switch, journal or token values. No old key is deleted or rewritten.
export function stageStorageMigration(storage) {
  const plan = inspectStorage(storage);
  if (plan.some(row => row.status === "conflict")) {
    return { ok: false, reason: "conflict", plan };
  }
  const pending = plan.filter(row => row.status === "copy-needed");
  const copies = [];
  try {
    for (const { suffix } of pending) {
      const oldKey = `aurelia.${suffix}`;
      const newKey = `gracex.${suffix}`;
      const value = storage.getItem(oldKey);
      if (value === null || storage.getItem(newKey) !== null) throw Error("concurrent change");
      copies.push({ key: newKey, value });
      storage.setItem(newKey, value);
      if (storage.getItem(newKey) !== value) throw Error("verification failed");
    }
    const verified = inspectStorage(storage);
    if (verified.some(row => row.status === "conflict" || row.status === "copy-needed")) throw Error("verification failed");
    return { ok: true, copied: copies.length, plan: verified };
  } catch {
    // Undo only values written by this invocation if still unchanged.
    let rollbackComplete = true;
    for (const { key, value } of copies.reverse()) {
      try {
        if (storage.getItem(key) === value) storage.removeItem(key);
        if (storage.getItem(key) !== null) rollbackComplete = false;
      } catch { rollbackComplete = false; }
    }
    return { ok: false, reason: "copy-failed", rollbackComplete };
  }
}

// Controlled cutover only after all legacy tabs/workers are quiesced. The
// default remains the existing namespace, so preparing the release is safe.
export const NAMESPACE_MARKER = "gracex.storageNamespace.v1";
export function storageKey(suffix, storage) {
  if (!STORAGE_SUFFIXES.includes(suffix)) throw Error("Unknown storage key");
  let current = false;
  try { current = (storage ?? globalThis.localStorage)?.getItem(NAMESPACE_MARKER) === "gracex"; } catch {}
  return `${current ? "gracex" : "aurelia"}.${suffix}`;
}

// This is never called by the application. The release operator invokes it
// once in a controlled browser maintenance window, then reloads every tab.
export function activateStorageMigration(storage) {
  try {
    if (storage.getItem(NAMESPACE_MARKER) === "gracex") return { ok: true, alreadyActive: true };
    const staged = stageStorageMigration(storage);
    if (!staged.ok) return staged;
    storage.setItem(NAMESPACE_MARKER, "gracex");
    if (storage.getItem(NAMESPACE_MARKER) !== "gracex") throw Error("marker verification failed");
    return { ok: true, copied: staged.copied };
  } catch {
    return { ok: false, reason: "activation-failed", inspectMarker: true };
  }
}
