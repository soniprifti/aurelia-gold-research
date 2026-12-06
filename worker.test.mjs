import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{credentialsReady} from './worker.mjs';
const request = path => new Request('https://gracex.example'+path);
async function fixture() {
  const keys = await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  return {OWNER_CODE:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'),VAPID_PRIVATE_JWK:JSON.stringify(await crypto.subtle.exportKey('jwk',keys.privateKey)),VAPID_PUBLIC_KEY:Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url')};
}
test('matching locally generated credentials pass',async()=>assert.equal(await credentialsReady(await fixture()),true));
test('mismatched public key fails',async()=>{const a=await fixture(),b=await fixture();a.VAPID_PUBLIC_KEY=b.VAPID_PUBLIC_KEY;assert.equal(await credentialsReady(a),false)});
test('mismatched private scalar fails',async()=>{const a=await fixture(),b=await fixture();const j=JSON.parse(a.VAPID_PRIVATE_JWK);j.d=JSON.parse(b.VAPID_PRIVATE_JWK).d;a.VAPID_PRIVATE_JWK=JSON.stringify(j);assert.equal(await credentialsReady(a),false)});
test('missing or malformed secrets fail closed',async()=>{assert.equal(await credentialsReady({}),false);const a=await fixture();a.OWNER_CODE='OWNER_CODE';assert.equal(await credentialsReady(a),false);a.OWNER_CODE='A'.repeat(43);a.VAPID_PRIVATE_JWK='not json';assert.equal(await credentialsReady(a),false)});
test('health reports only readiness booleans, not secrets',async()=>{const a=await fixture();const r=await worker.fetch(request('/api/background-health'),{...a,DB:{prepare(){throw Error('Unexpected query')}}});assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'no-store');assert.deepEqual(await r.json(),{databaseBinding:true,credentialsReady:true,monitoring:false,notifications:false})});
test('missing binding is unavailable',async()=>{const r=await worker.fetch(request('/api/background-health'),{});assert.equal(r.status,503);assert.equal((await r.json()).databaseBinding,false)});
test('existing site requests are passed unchanged to assets',async()=>{const req=request('/index.html');const res=await worker.fetch(req,{ASSETS:{fetch(r){assert.equal(r,req);return new Response('GRACEX')}}});assert.equal(await res.text(),'GRACEX')});
test('no cron handler or notification entry point active',()=>assert.deepEqual(Object.keys(worker),['fetch']));
