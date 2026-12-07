import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{credentialsReady,api,authorized} from './worker.mjs';
import {validSubscription,encrypt,jwt,deliver,PushDeliveryError} from './webpush.mjs';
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
test('scheduled scanner handler is present',()=>assert.equal(typeof worker.scheduled,'function'));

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

test('real delivery function constructs encrypted non-redirecting request',async()=>{
 const a=await fixture();const {s}=await subscription();
 let sent=0;
 const result=await deliver(s,{type:'gracex-signal-v1',title:'Test'},a,async(url,init)=>{
  assert.equal(url,s.endpoint);assert.equal(init.method,'POST');assert.equal(init.redirect,'manual');
  assert.equal(init.headers['Content-Encoding'],'aes128gcm');assert.ok(init.headers.Authorization.startsWith('vapid t='));
  assert.ok(init.body instanceof Uint8Array);assert.ok(init.body.length>86);
  assert.equal(init.signal.aborted,false);sent++;return new Response(null,{status:201});
 });
 assert.equal(result.status,201);assert.equal(sent,1);
});
test('delivery failures expose only fixed stage identifiers',async()=>{
 const a=await fixture();const {s}=await subscription();
 await assert.rejects(deliver(s,{},a,async()=>{throw Error('private endpoint details')}),e=>e instanceof PushDeliveryError&&e.stage==='transport'&&e.message==='transport');
 await assert.rejects(deliver(s,{}, {...a,VAPID_PRIVATE_JWK:'invalid'},async()=>{throw Error('must not fetch')}),e=>e instanceof PushDeliveryError&&e.stage==='signing');
 await assert.rejects(deliver({...s,keys:{...s.keys,p256dh:'A'.repeat(87)}},{},a,async()=>{throw Error('must not fetch')}),e=>e instanceof PushDeliveryError&&e.stage==='encryption');
});
test('authenticated delivery errors are safe and retain the cooldown',async()=>{
 const a=await fixture();const {s}=await subscription();let claimed=false;
 const DB={prepare(sql){return{bind(){return{async first(){return{subscription:JSON.stringify(s)}},async run(){assert.ok(sql.startsWith('INSERT INTO alerts'));const changes=claimed?0:1;claimed=true;return{meta:{changes}}}}}}}};
 const req=()=>new Request('https://gracex.soniprifti77.workers.dev/api/push/test',{method:'POST',headers:{Origin:'https://gracex.soniprifti77.workers.dev',Authorization:'Bearer '+a.OWNER_CODE,'Content-Type':'application/json'},body:JSON.stringify({subscription:s})});
 const send=async()=>{throw new PushDeliveryError('transport')};
 const r=await api(req(),{...a,DB},send);assert.equal(r.status,502);assert.deepEqual(await r.json(),{error:'push_delivery_transport'});
 assert.equal((await api(req(),{...a,DB},send)).status,429);
});

test('only the private Beta origin receives cross-origin reads on public robot GET routes',async()=>{
 const base='https://gracex.soniprifti77.workers.dev',beta='https://gracex-chart-workspace.longmotor32.chatgpt.site';
 const read=(path,origin,method='GET')=>api(new Request(base+path,{method,headers:{Origin:origin}}),{});
 for(const path of ['/api/robot','/api/robot/signal/gx8-BTCUSD-5m-1800000000000-long']){
  const permitted=await read(path,beta);
  assert.equal(permitted.status,503);
  assert.equal(permitted.headers.get('Access-Control-Allow-Origin'),beta);
  assert.equal(permitted.headers.get('Access-Control-Allow-Credentials'),null);
  assert.match(permitted.headers.get('Vary'),/Origin/);
  assert.equal((await read(path,'https://elsewhere.example')).headers.get('Access-Control-Allow-Origin'),null);
  assert.equal((await read(path,beta,'POST')).headers.get('Access-Control-Allow-Origin'),null);
 }
 assert.equal((await read('/api/v2/control',beta,'POST')).headers.get('Access-Control-Allow-Origin'),null);
});
