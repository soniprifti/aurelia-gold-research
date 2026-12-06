import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import worker from "./push-worker.mjs";

const origin = "https://test.example";
const owner = "a".repeat(43), other = "b".repeat(43);
const hash = s => createHash("sha256").update(s).digest("base64url");
const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/synthetic", keys: { p256dh: "fixture", auth: "fixture" } };
function fixture(binding = hash(owner), writeChanges = 1) {
  const calls = [];
  const env = { ALLOWED_ORIGIN: origin, DB: {
    prepare(sql) { return { bind(...args) { calls.push({sql,args}); return {
      first: async () => {
        if (sql.startsWith("SELECT paper_state_json")) {
          assert.match(sql, /WHERE id = \?1 AND journal_id = \?2/);
          return args[1] === binding ? {paper_state_json: JSON.stringify({events:[{type:"ENTRY"}]})} : null;
        }
        return binding === undefined ? null : {journal_id: binding};
      },
      all: async () => ({results: []}),
      run: async () => ({meta: {changes: sql.startsWith("DELETE FROM push_subscriptions") ? Number(args[1] === binding) : writeChanges}})
    }; } }; },
    batch: async () => []
  }};
  const post = (path, body, headers = {}) => worker.fetch(new Request(`https://worker.example/push/${path}`, {
    method: "POST", headers: {Origin: origin, "Content-Type": "application/json", ...headers}, body: JSON.stringify(body)
  }),env);
  return {env, calls, post};
}

test("endpoint alone cannot read, clear, or change a journal", async () => {
  const f = fixture();
  for (const [path, body] of [["state",{}],["journal",{clear:true}],["subscribe",{config:{}}],["unsubscribe",{}]]) {
    const r = await f.post(path,{subscription,...body});
    assert.equal(r.status,400);
  }
  assert.equal(f.calls.length,0);
});
test("another token cannot read subscription events", async () => {
  const f=fixture(); const r=await f.post("state",{subscription,journalToken:other});
  assert.equal(r.status,200); assert.deepEqual((await r.json()).events,[]);
  assert.ok(f.calls.some(c=>c.args[0]===hash(subscription.endpoint)&&c.args[1]===hash(other)));
});
test("matching token can still read subscription events", async () => {
  const f=fixture(); const r=await f.post("state",{subscription,journalToken:owner});
  assert.equal(r.status,200); assert.equal((await r.json()).events.length,1);
});
test("existing subscription cannot be rebound by another token", async () => {
  const f=fixture(); const r=await f.post("subscribe",{subscription,journalToken:other,config:{killSwitch:true}});
  assert.equal(r.status,403); assert.ok(f.calls.every(c=>c.sql.startsWith("SELECT")));
});
test("legacy unbound subscription is preserved and cannot be claimed automatically", async () => {
  for(const binding of [null,hash(subscription.endpoint)]) {
    const f=fixture(binding); const r=await f.post("subscribe",{subscription,journalToken:owner});
    assert.equal(r.status,403); assert.ok(f.calls.every(c=>c.sql.startsWith("SELECT")));
  }
});
test("SQL update guard prevents a concurrent different-token overwrite", async () => {
  const f=fixture(hash(owner),0); const r=await f.post("subscribe",{subscription,journalToken:owner});
  assert.equal(r.status,403); assert.match(f.calls.find(c=>c.sql.startsWith("INSERT")).sql,/WHERE push_subscriptions\.journal_id = excluded\.journal_id/);
});
test("unsubscribe is scoped to the matching journal token", async () => {
  const f=fixture(); assert.equal((await f.post("unsubscribe",{subscription,journalToken:other})).status,403);
  assert.equal((await f.post("unsubscribe",{subscription,journalToken:owner})).status,200);
  assert.ok(f.calls.every(c=>c.sql.includes("AND journal_id = ?2")));
});
test("unsupported media, malformed JSON and oversized bodies rejected before DB access", async () => {
  const f=fixture(); assert.equal((await f.post("journal",{}, {"Content-Type":"text/plain"})).status,415);
  const malformed = await worker.fetch(new Request("https://worker.example/push/journal",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:"{"}),f.env);
  assert.equal(malformed.status,400);
  assert.equal((await f.post("journal",{extra:"x".repeat(1024*1024)})).status,413);
  assert.equal((await f.post("journal",{}, {"Content-Length":"1048577"})).status,413);
  assert.equal(f.calls.length,0);
});
