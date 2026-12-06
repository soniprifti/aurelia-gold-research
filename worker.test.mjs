import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{credentialsReady,api,authorized} from './worker.mjs';
import {validSubscription,encrypt,jwt} from './webpush.mjs';
import {hkdfSync,createDecipheriv} from 'node:crypto';
const request = path => new Request('https://gracex.soniprifti77.workers.dev'+path);
async function fixture() {
  const keys = await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  return {OWNER_CODE:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'),VAPID_PRIVATE_JWK:JSON.stringify(await crypto.subtle.exportKey('jwk',keys.privateKey)),VAPID_PUBLIC_KEY:Buffer.from(await crypto.subtle.exportKey('raw',keys.publicKey)).toString('base64url')};
}
test('matching locally generated credentials pass',async()=>assert.equal(await credentialsReady(await fixture()),true));
test('mismatched public key fails',async()=>{const a=await fixture(),b=await fixture();a.VAPID_PUBLIC_KEY=b.VAPID_PUBLIC_KEY;assert.equal(await credentialsReady(a),false)});
test('mismatched private scalar fails',async()=>{const a=await fixture(),b=await fixture();const j=JSON.parse(a.VAPID_PRIVATE_JWK);j.d=JSON.parse(b.VAPID_PRIVATE_JWK).d;a.VAPID_PRIVATE_JWK=JSON.stringify(j);assert.equal(await credentialsReady(a),false)});
test('missing or malformed secrets fail closed',async()=>{assert.equal(await credentialsReady({}),false);const a=await fixture();a.OWNER_CODE='OWNER_CODE';assert.equal(await credentialsReady(a),false);a.OWNER_CODE='A'.repeat(43);a.VAPID_PRIVATE_JWK='not json';assert.equal(await credentialsReady(a),false)});
test('health reports only readiness booleans, not secrets',async()=>{const a=await fixture();const r=await worker.fetch(request('/api/background-health'),{...a,DB:{prepare(){throw Error('Unexpected query')}}});assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'no-store');assert.deepEqual(await r.json(),{databaseBinding:true,credentialsReady:true,monitoring:false,notifications:false,enrollmentAvailable:true})});
test('missing binding is unavailable',async()=>{const r=await worker.fetch(request('/api/background-health'),{});assert.equal(r.status,503);assert.equal((await r.json()).databaseBinding,false)});
test('existing site requests are passed unchanged to assets',async()=>{const req=request('/index.html');const res=await worker.fetch(req,{ASSETS:{fetch(r){assert.equal(r,req);return new Response('GRACEX')}}});assert.equal(await res.text(),'GRACEX')});
test('no scheduled scanner handler active',()=>assert.deepEqual(Object.keys(worker),['fetch']));

async function subscription(){
 const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 return {pair,s:{endpoint:'https://fcm.googleapis.com/fcm/send/test-token',keys:{p256dh:Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url'),auth:Buffer.alloc(16,7).toString('base64url')}}};
}
test('encryption interoperates with independent Node HKDF and AES-GCM decrypt',async()=>{
 const {pair,s}=await subscription();const body=Buffer.from(await encrypt(s,'GRACEX test'));
 const salt=body.subarray(0,16),pub=body.subarray(21,86);
 assert.equal(body.readUInt32BE(16),4096);assert.equal(body[20],65);
 const ep=await crypto.subtle.importKey('raw',pub,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const shared=Buffer.from(await crypto.subtle.deriveBits({name:'ECDH',public:ep},pair.privateKey,256));
 const ikm=hkdfSync('sha256',shared,Buffer.from(s.keys.auth,'base64url'),Buffer.concat([Buffer.from('WebPush: info\0'),Buffer.from(s.keys.p256dh,'base64url'),pub]),32);
 const cek=hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16);
 const iv=hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: nonce\0'),12);
 const d=createDecipheriv('aes-128-gcm',Buffer.from(cek),Buffer.from(iv));d.setAuthTag(body.subarray(-16));
 assert.deepEqual(Buffer.concat([d.update(body.subarray(86,-16)),d.final()]),Buffer.concat([Buffer.from('GRACEX test'),Buffer.from([2])]));
});
test('VAPID JWT signature and audience verify',async()=>{const a=await fixture();const j=JSON.parse(a.VAPID_PRIVATE_JWK);const t=await jwt('https://fcm.googleapis.com',j);const [h,p,s]=t.split('.');const k=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:j.x,y:j.y},{name:'ECDSA',namedCurve:'P-256'},false,['verify']);assert.equal(JSON.parse(Buffer.from(p,'base64url')).aud,'https://fcm.googleapis.com');assert.equal(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},k,Buffer.from(s,'base64url'),Buffer.from(h+'.'+p)),true)});
test('subscription allowlist rejects arbitrary hosts and URL credentials',async()=>{const {s}=await subscription();assert.equal(validSubscription(s),true);for(const endpoint of ['https://example.com/fcm/send/test','https://fcm.googleapis.com.evil.test/fcm/send/test','https://a@fcm.googleapis.com/fcm/send/test','https://fcm.googleapis.com/other','https://fcm.googleapis.com/fcm/send/test?x=1'])assert.equal(validSubscription({...s,endpoint}),false)});
test('wrong owner and cross-origin requests never access database',async()=>{const a=await fixture();const DB={prepare(){throw Error('must not access DB')}};const r=await api(new Request('https://gracex.soniprifti77.workers.dev/api/push/enroll',{method:'POST',headers:{Origin:'https://gracex.soniprifti77.workers.dev',Authorization:'Bearer '+'A'.repeat(43)}}),{...a,DB});assert.equal(r.status,401);const q=await api(new Request('https://gracex.soniprifti77.workers.dev/api/push/enroll',{method:'POST',headers:{Origin:'https://evil.test',Authorization:'Bearer '+a.OWNER_CODE}}),{...a,DB});assert.equal(q.status,403)});
test('enrollment and test use authenticated device, one test per minute',async()=>{const a=await fixture();const {s}=await subscription();let stored=null,claimed=false,sends=0;const DB={prepare(sql){return{bind(...v){return{async run(){if(sql.startsWith('INSERT INTO device')){stored=v[0];return{meta:{changes:1}}}if(sql.startsWith('INSERT INTO alerts')){const changes=claimed?0:1;claimed=true;return{meta:{changes}}}if(sql.startsWith('DELETE FROM device')){if(stored===v[0])stored=null;return{meta:{changes:1}}}throw Error('unexpected SQL')},async first(){return stored===v[0]?{subscription:stored}:null}}}}}};const req=action=>new Request('https://gracex.soniprifti77.workers.dev/api/push/'+action,{method:'POST',headers:{Origin:'https://gracex.soniprifti77.workers.dev',Authorization:'Bearer '+a.OWNER_CODE,'Content-Type':'application/json'},body:JSON.stringify({subscription:s,watchlist:'BTCUSD,ETHUSD'})});const env={...a,DB};const send=async(sub,payload)=>{assert.equal(sub.endpoint,s.endpoint);assert.equal(payload.type,'gracex-signal-v1');sends++;return new Response(null,{status:201})};assert.equal((await api(req('test'),env,send)).status,404);assert.equal((await api(req('enroll'),env,send)).status,200);assert.equal((await api(req('test'),env,send)).status,200);assert.equal((await api(req('test'),env,send)).status,429);assert.equal(sends,1);assert.equal((await api(req('remove'),env,send)).status,200);assert.equal((await api(req('test'),env,send)).status,404)});
