import assert from "node:assert/strict";
import test from "node:test";
import { createVapidJwt, encryptWebPushPayload, normalizedConfig } from "./push-worker.mjs";
import { DEFAULT_MODEL } from "./adaptive-learner.mjs";

const encoder = new TextEncoder();
const decode = value => Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")
  + "=".repeat((4 - value.length % 4) % 4)), char => char.charCodeAt(0));
const join = (...values) => {
  const output = new Uint8Array(values.reduce((size, value) => size + value.length, 0));
  let offset = 0;
  for (const value of values) { output.set(value, offset); offset += value.length; }
  return output;
};
const hmac = async (keyBytes, message) => {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
};
async function hkdfExpand(prk, info, length) {
  const output = new Uint8Array(length);
  let previous = new Uint8Array(0), offset = 0, counter = 1;
  while (offset < length) {
    previous = await hmac(prk, join(previous, info, Uint8Array.of(counter++)));
    const count = Math.min(previous.length, length - offset);
    output.set(previous.subarray(0, count), offset);
    offset += count;
  }
  return output;
}

test("VAPID authorization is a verifiable ES256 JWT scoped to the push service", async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const jwt = await createVapidJwt("https://push.example", privateJwk, "https://aurelia.example/", 1_800_000_000_000);
  const [header, body, signature] = jwt.split(".");
  const claims = JSON.parse(new TextDecoder().decode(decode(body)));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(decode(header))), { typ: "JWT", alg: "ES256" });
  assert.equal(claims.aud, "https://push.example");
  assert.equal(claims.exp, 1_800_043_200);
  assert.equal(claims.sub, "https://aurelia.example/");
  assert.equal(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey,
    decode(signature), encoder.encode(`${header}.${body}`)), true);
});

test("Web Push record decrypts with the subscriber ECDH key and auth secret", async () => {
  const subscriber = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", subscriber.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const b64 = value => btoa(String.fromCharCode(...value)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const payload = JSON.stringify({ title: "BTCUSD LONG trend watch", body: "Wait for confirmation." });
  const record = await encryptWebPushPayload({ keys: { p256dh: b64(publicKey), auth: b64(auth) } }, payload);
  assert.equal(record[20], 65);
  assert.deepEqual([...record.slice(16, 20)], [0, 0, 16, 0]);

  const salt = record.slice(0, 16), serverPublic = record.slice(21, 86), ciphertext = record.slice(86);
  const serverKey = await crypto.subtle.importKey("raw", serverPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: serverKey }, subscriber.privateKey, 256));
  const authPrk = await hmac(auth, shared);
  const inputKey = await hkdfExpand(authPrk, join(encoder.encode("WebPush: info\0"), publicKey, serverPublic), 32);
  const contentPrk = await hmac(salt, inputKey);
  const contentKey = await hkdfExpand(contentPrk, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(contentPrk, encoder.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["decrypt"]);
  const plaintext = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, key, ciphertext));
  assert.equal(plaintext.at(-1), 2);
  assert.equal(new TextDecoder().decode(plaintext.subarray(0, -1)), payload);
});

test("push config clamps unsupported modes and preserves valid models", () => {
  assert.deepEqual(normalizedConfig({ symbol: "ETHUSD", interval: "15m", mode: "strict", currentSide: "short", lastBarTime: 123 }), {
    symbol: "ETHUSD", interval: "15m", mode: "strict", model: DEFAULT_MODEL,
    currentSide: "short", lastBarTime: 123,
  });
  const fallback = normalizedConfig({ symbol: "bad symbol", interval: "10m", mode: "other", currentSide: "up" });
  assert.equal(fallback.symbol, "BTCUSD");
  assert.equal(fallback.interval, "15m");
  assert.equal(fallback.mode, "trend");
  assert.equal(fallback.currentSide, "none");
});
