// RFC 8291 single-record aes128gcm payload and RFC 8292 VAPID authentication.
const enc=new TextEncoder();
export const b64=b=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const dec=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const join=(...parts)=>{const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let i=0;for(const p of parts){out.set(p,i);i+=p.length}return out};
async function hkdf(ikm,salt,info,len){const key=await crypto.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']);return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,len*8))}
export async function encrypt(sub,payload){
 const ua=dec(sub.keys.p256dh),auth=dec(sub.keys.auth);
 const peer=await crypto.subtle.importKey('raw',ua,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const pub=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
 const shared=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:peer},pair.privateKey,256));
 const ikm=await hkdf(shared,auth,join(enc.encode('WebPush: info\0'),ua,pub),32);
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const key=await hkdf(ikm,salt,enc.encode('Content-Encoding: aes128gcm\0'),16);
 const iv=await hkdf(ikm,salt,enc.encode('Content-Encoding: nonce\0'),12);
 const plain=join(enc.encode(payload),Uint8Array.of(2));
 if(plain.length>3993)throw Error('payload too long');
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,tagLength:128},await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt']),plain));
 return join(salt,Uint8Array.of(0,0,16,0,65),pub,cipher);
}
export async function jwt(audience,jwk){
 const header=b64(enc.encode(JSON.stringify({typ:'JWT',alg:'ES256'})));
 const payload=b64(enc.encode(JSON.stringify({aud:audience,exp:Math.floor(Date.now()/1000)+3600,sub:'https://gracex.soniprifti77.workers.dev/'})));
 const input=header+'.'+payload;
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const sig=new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,enc.encode(input)));
 return input+'.'+b64(sig);
}
export function validSubscription(s){
 try{
 const u=new URL(s.endpoint);
 const host=u.hostname;
 const allowed=(host==='fcm.googleapis.com'&&/^\/fcm\/send\/[A-Za-z0-9_:\-]+$/.test(u.pathname))||
 ((host==='push.services.mozilla.com'||host.endsWith('.push.services.mozilla.com'))&&/^\/wpush\//.test(u.pathname))||
 ((host==='web.push.apple.com'||host.endsWith('.push.apple.com'))&&u.pathname.length>10);
 return typeof s.endpoint==='string'&&s.endpoint.length<=2048&&u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&!u.port&&!u.search&&allowed&&/^[A-Za-z0-9_-]{87}$/.test(s.keys?.p256dh||'')&&/^[A-Za-z0-9_-]{22}$/.test(s.keys?.auth||'');
 }catch{return false}
}
export class PushDeliveryError extends Error {
 constructor(stage){super(stage);this.name='PushDeliveryError';this.stage=stage;}
}
export async function deliver(sub,payload,env,fetcher=(url,init)=>fetch(url,init)){
 if(!validSubscription(sub))throw new PushDeliveryError('subscription');
 const u=new URL(sub.endpoint);
 let token,body;
 try{token=await jwt(u.origin,JSON.parse(env.VAPID_PRIVATE_JWK));}catch{throw new PushDeliveryError('signing');}
 try{body=await encrypt(sub,JSON.stringify(payload));}catch{throw new PushDeliveryError('encryption');}
 try{
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  try{return await fetcher(u.href,{method:'POST',redirect:'manual',headers:{Authorization:'vapid t='+token+', k='+env.VAPID_PUBLIC_KEY,'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:String(Number.isInteger(payload.ttl)?Math.max(0,Math.min(300,payload.ttl)):300)},body,signal:controller.signal});}
  finally{clearTimeout(timer);}
 }catch{throw new PushDeliveryError('transport');}
}
