// Never use a transient or unverified identity for server journal operations.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function journalIdentity(storage, tokenKey, cursorKey, random = globalThis.crypto) {
  try {
    const existing = storage.getItem(tokenKey);
    if (TOKEN_PATTERN.test(existing || "")) return { token: existing, created: false };
    if (existing !== null) throw new Error("invalid stored identity");
    const bytes = random.getRandomValues(new Uint8Array(32));
    const token = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    if (!TOKEN_PATTERN.test(token)) throw new Error("invalid generated identity");
    storage.removeItem(cursorKey);
    // Another tab may have initialized the identity while this call was running.
    const latest = storage.getItem(tokenKey);
    if (TOKEN_PATTERN.test(latest || "")) return { token: latest, created: false };
    if (latest !== null) throw new Error("invalid stored identity");
    storage.setItem(tokenKey, token);
    if (storage.getItem(tokenKey) !== token) throw new Error("identity not persisted");
    return { token, created: true };
  } catch {
    throw new Error("Journal identity unavailable. Browser backup is paused; keep your local records and check storage settings.");
  }
}
