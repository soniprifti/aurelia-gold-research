import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';
const request = path => new Request('https://gracex.example'+path);
test('health reports only binding presence, not active monitoring', async () => {
  const res = await worker.fetch(request('/api/background-health'), {DB:{prepare(){throw Error('Unexpected query')}}});
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{databaseBinding:true,monitoring:false,notifications:false});
});
test('missing binding is reported unavailable', async () => {
  const res = await worker.fetch(request('/api/background-health'),{});
  assert.equal(res.status,503);
  assert.equal((await res.json()).databaseBinding,false);
});
test('existing site requests are passed unchanged to assets', async () => {
  const req = request('/index.html');
  const res = await worker.fetch(req,{ASSETS:{fetch(r){assert.equal(r,req);return new Response('GRACEX')}}});
  assert.equal(await res.text(),'GRACEX');
});
test('no cron handler or notification entry point active',()=>assert.deepEqual(Object.keys(worker),['fetch']));
