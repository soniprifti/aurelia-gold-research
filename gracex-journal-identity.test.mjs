import assert from "node:assert/strict";
import test from "node:test";
import { journalIdentity } from "./gracex-journal-identity.mjs";
const key = "token", cursor = "cursor", saved = "a".repeat(43);
const fixture = (entries = []) => {
  const map = new Map(entries);
  return { map, getItem: k => map.has(k) ? map.get(k) : null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k) };
};
const random = { getRandomValues: bytes => bytes.fill(17) };
const read = s => journalIdentity(s,key,cursor,random);
test("preserves an existing valid journal token and cursor", () => {
  const s = fixture([[key,saved],[cursor,"old"]]);
  assert.deepEqual(read(s),{ token:saved,created:false });
  assert.equal(s.getItem(cursor),"old");
});
test("new token is persisted before use and reused", () => {
  const s = fixture([[cursor,"old"]]); const a = read(s);
  assert.equal(a.created,true); assert.match(a.token,/^[A-Za-z0-9_-]{43}$/);
  assert.equal(s.getItem(cursor),null); assert.equal(s.getItem(key),a.token);
  assert.deepEqual(read(s),{token:a.token,created:false});
});
test("unavailable storage fails without a transient identity", () => {
  const s = fixture(); s.getItem = () => { throw Error("private detail"); };
  assert.throws(()=>read(s), /Journal identity unavailable/);
});
test("malformed identity is preserved for recovery, not replaced", () => {
  const s = fixture([[key,"old-invalid"],[cursor,"old"]]);
  assert.throws(()=>read(s), /Journal identity unavailable/);
  assert.equal(s.getItem(key),"old-invalid"); assert.equal(s.getItem(cursor),"old");
});
test("quota failure or silent persistence failure cannot return a token", () => {
  for (const set of [()=>{throw Error("quota")},()=>{}]) {
    const s=fixture(); s.setItem=set;
    assert.throws(()=>read(s), /Journal identity unavailable/);
  }
});
test("cursor failure prevents a new identity from being installed", () => {
  const s=fixture([[cursor,"old"]]); s.removeItem=()=>{throw Error("blocked")};
  assert.throws(()=>read(s), /Journal identity unavailable/); assert.equal(s.getItem(key),null);
});
