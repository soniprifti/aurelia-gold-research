import {runPractice,practiceStatus} from './practice-five.mjs';
import {goldFeed} from './gold-robot/api.mjs';
import {run as runGold,setAlerts as setGoldAlerts,alertsOn as goldAlertsOn} from './gold-robot/worker.mjs';
import {runTrial,trialStatus} from './paper-trial.mjs';
import {runCentral,centralStatus,selectedMarketScan,ownAlertReceipts,signalDetail,setEnabled,init as initCentral,enroll as enrollCentral,subscriber,remove as removeCentral} from './central.mjs';
import {runMonitor,monitorStatus,supported} from './monitor.mjs';
import {validSubscription,deliver,PushDeliveryError} from './webpush.mjs';
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export async function credentialsReady(env) {
  try {
    if (typeof env.OWNER_CODE !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(env.OWNER_CODE)) return false;
    if (typeof env.VAPID_PUBLIC_KEY !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(env.VAPID_PUBLIC_KEY)) return false;
    if (typeof env.VAPID_PRIVATE_JWK !== 'string' || env.VAPID_PRIVATE_JWK.length > 2048) return false;
    const jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !['x','y','d'].every(k => typeof jwk[k] === 'string' && /^[A-Za-z0-9_-]{43}$/.test(jwk[k]))) return false;
    const algorithm = {name:'ECDSA',namedCurve:'P-256'};
    const privateKey = await crypto.subtle.importKey('jwk',jwk,algorithm,false,['sign']);
    const publicKey = await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:jwk.x,y:jwk.y},algorithm,true,['verify']);
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw',publicKey));
    if (b64(raw) !== env.VAPID_PUBLIC_KEY) return false;
    const message = new TextEncoder().encode('GRACEX local credential verification');
    const signature = await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,message);
    return await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,signature,message);
  } catch { return false; }
}
const ORIGIN='https://gracex.soniprifti77.workers.dev';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
// This feed is already public. Only the private Beta UI may read it across origins.
const BETA_ORIGIN='https://gracex-chart-workspace.longmotor32.chatgpt.site';
function publicRobotJson(req,data,status=200){
 const r=json(data,status);r.headers.append('Vary','Origin');
 if(req.method==='GET'&&req.headers.get('Origin')===BETA_ORIGIN)
  r.headers.set('Access-Control-Allow-Origin',BETA_ORIGIN);
 return r;
}
export async function authorized(req,secret){
 if(typeof secret!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(secret))return false;
 const a=req.headers.get('Authorization')||'';
 if(!/^Bearer [A-Za-z0-9_-]{43}$/.test(a))return false;
 const enc=new TextEncoder();
 const x=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(a.slice(7))));
 const y=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(secret)));
 let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;
}
async function boundedJson(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('Content-Type')||'')||Number(req.headers.get('Content-Length'))>8192||!req.body)throw Error('bad body');
 const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let n=0,txt='';
 try{while(true){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;if(n>8192){await reader.cancel();throw Error('too large')}txt+=decoder.decode(value,{stream:true})}return JSON.parse(txt+decoder.decode())}finally{reader.releaseLock()}
}
const readyBinding=env=>Boolean(env.DB&&typeof env.DB.prepare==='function');
export async function api(req,env,send=deliver){
 const path=new URL(req.url).pathname;
 if(path.startsWith('/api/robot/signal/')){
  if(req.method!=='GET')return publicRobotJson(req,{error:'method_not_allowed'},405);
  if(!readyBinding(env))return publicRobotJson(req,{error:'not_ready'},503);
  try{const row=await signalDetail(env.DB,path.slice('/api/robot/signal/'.length));return row?publicRobotJson(req,row):publicRobotJson(req,{error:'signal_not_found'},404)}catch{return publicRobotJson(req,{error:'robot_status_unavailable'},503)}
 }
 if(path.startsWith('/api/robot/market/')){
  if(req.method!=='GET')return json({error:'method_not_allowed'},405);
  if(!readyBinding(env))return json({error:'not_ready'},503);
  try{const row=await selectedMarketScan(env.DB,path.slice('/api/robot/market/'.length));return row?json(row):json({error:'invalid_market'},400)}
  catch{return json({error:'robot_status_unavailable'},503)}
 }
 if(path==='/api/robot/practice-five'){
  if(req.method!=='GET')return json({error:'method_not_allowed'},405);
  if(!readyBinding(env))return json({error:'not_ready'},503);
  try{return json(await practiceStatus(env.DB))}catch{return json({error:'practice_unavailable'},503)}
 }
 if(path==='/api/robot/trial'){
  if(req.method!=='GET')return json({error:'method_not_allowed'},405);
  if(!readyBinding(env))return json({error:'not_ready'},503);
  try{return json(await trialStatus(env.DB))}catch{return json({error:'trial_unavailable'},503)}
 }
 // Aurum: does this phone get gold alerts? No code needed: the push endpoint is the phone's own secret.
 if(path==='/api/gold/alerts/status'){
  if(req.method!=='POST'||req.headers.get('Origin')!==ORIGIN)return json({error:'origin_or_method_not_allowed'},403);
  if(!readyBinding(env))return json({error:'not_ready'},503);
  try{const d=await boundedJson(req);if(typeof d.endpoint!=='string'||!d.endpoint.startsWith('https://')||d.endpoint.length>1000)return json({error:'invalid_request'},400);return json({on:await goldAlertsOn(env.DB,d.endpoint)})}catch{return json({error:'request_failed'},400)}
 }
 // Aurum gold alerts: their own device list, owner code required like GraceX alerts.
 if(path==='/api/gold/alerts'){
  if(req.method!=='POST'||req.headers.get('Origin')!==ORIGIN)return json({error:'origin_or_method_not_allowed'},403);
  if(!await authorized(req,env.OWNER_CODE))return json({error:'not_authorized'},401);
  if(!readyBinding(env)||!env.VAPID_PRIVATE_JWK)return json({error:'not_ready'},503);
  try{const data=await boundedJson(req);if(!validSubscription(data.subscription)||typeof data.on!=='boolean')return json({error:'invalid_request'},400);return json(await setGoldAlerts(env.DB,data.subscription,data.on))}
  catch(e){return json({error:e.message==='too_many_devices'?'too_many_devices':'request_failed'},400)}
 }
 if(path==='/api/gold'){try{return json(await goldFeed(env))}catch(e){return json({error:'gold_prices_unavailable',code:String(e?.code||'error')},503)}}
 if(path==='/api/robot'){
  if(req.method!=='GET')return publicRobotJson(req,{error:'method_not_allowed'},405);
  if(!readyBinding(env))return publicRobotJson(req,{error:'not_ready'},503);
  try{return publicRobotJson(req,await centralStatus(env.DB))}catch{return publicRobotJson(req,{error:'robot_status_unavailable'},503)}
 }
 if(path.startsWith('/api/v2/')){
  if(req.method!=='POST'||req.headers.get('Origin')!==ORIGIN)return json({error:'origin_or_method_not_allowed'},403);
  if(!readyBinding(env))return json({error:'not_ready'},503);
  try{
   const data=await boundedJson(req);
   if(path==='/api/v2/control'){
    if(!await authorized(req,env.OWNER_CODE))return json({error:'not_authorized'},401);
    return json(await setEnabled(env.DB,data.enabled));
   }
   await initCentral(env.DB);
   const token=req.headers.get('Authorization')?.replace(/^Bearer /,'')||'';
   const sub=data.subscription;
   if(!validSubscription(sub))return json({error:'invalid_subscription'},400);
   if(path==='/api/v2/enroll')return json(await enrollCentral(env.DB,sub,token,data.filter,Date.now(),data.headsUp===true));
   const row=await subscriber(env.DB,sub,token);
   if(!row)return json({error:'not_registered'},401);
   if(path==='/api/v2/remove'){
    // Remove legacy owner registration only when the same endpoint was opted into v2.
    const legacy=await env.DB.prepare('SELECT subscription FROM device WHERE id=1').first();
    if(legacy){try{if(JSON.parse(legacy.subscription).endpoint===sub.endpoint)await env.DB.prepare('DELETE FROM device WHERE id=1 AND subscription=?').bind(legacy.subscription).run()}catch{}}
    return json(await removeCentral(env.DB,sub,token));
   }
   if(path==='/api/v2/status')return json({ok:true,filter:row.filter,headsUp:row.heads_up===1});
  if(path==='/api/v2/receipts')return json({ok:true,receipts:await ownAlertReceipts(env.DB,row)});
   if(path==='/api/v2/test'){
    const now=Date.now();const claim=await env.DB.prepare("INSERT INTO alerts(tag,created_at,lease_until) VALUES(?,?,?) ON CONFLICT(tag) DO UPDATE SET created_at=excluded.created_at,lease_until=excluded.lease_until WHERE alerts.lease_until IS NULL OR alerts.lease_until<=?").bind('v2-test-'+row.id,now,now+60000,now).run();
    if(claim.meta?.changes!==1)return json({error:'wait_one_minute'},429);
    const res=await send(JSON.parse(row.subscription),{type:'gracex-signal-v1',title:'GRACEX · Test notification',body:'Your personal GRACEX alerts work. Test only.',tag:'gx8-test'},env);
    return json(res.ok?{ok:true}:{error:'push_provider_rejected',providerStatus:res.status},res.ok?200:502);
   }
   return json({error:'not_found'},404);
  }catch(e){const allowed=['invalid_registration','registration_conflict','invalid_filter','registration_limit_or_conflict','not_registered','invalid_setting'];return json({error:allowed.includes(e.message)?e.message:'request_failed'},400)}
 }

 if(path==='/api/background-health'){
  if(req.method!=='GET')return json({error:'method_not_allowed'},405);
  const credentials=await credentialsReady(env);let scans=[];if(readyBinding(env)){try{const data=await centralStatus(env.DB);scans=(data.scans||[]).map(r=>({...r,recent:Date.now()-r.checked_at<180000}));}catch{}}const monitoring=credentials&&scans.some(r=>r.recent);return json({databaseBinding:readyBinding(env),credentialsReady:credentials,monitoring,notifications:credentials&&scans.some(r=>r.recent&&r.delivery==='accepted'),enrollmentAvailable:true},readyBinding(env)?200:503);
 }
 if(path==='/api/push-key'){
  if(req.method!=='GET')return json({error:'method_not_allowed'},405);
  if(!/^[A-Za-z0-9_-]{87}$/.test(env.VAPID_PUBLIC_KEY||''))return json({error:'not_ready'},503);
  return json({publicKey:env.VAPID_PUBLIC_KEY});
 }
 if(!['/api/push/enroll','/api/push/test','/api/push/remove','/api/push/status'].includes(path))return json({error:'not_found'},404);
 if(req.method!=='POST'||req.headers.get('Origin')!==ORIGIN)return json({error:'origin_or_method_not_allowed'},403);
 if(!await authorized(req,env.OWNER_CODE))return json({error:'not_authorized'},401);
 if(!readyBinding(env)||!env.VAPID_PRIVATE_JWK||!env.VAPID_PUBLIC_KEY)return json({error:'not_ready'},503);
 try{
  const data=await boundedJson(req);
  if(!validSubscription(data.subscription))return json({error:'invalid_subscription'},400);
  const s=data.subscription;
  const clean=JSON.stringify({endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}});
  if(path==='/api/push/enroll'){
   const watchlist=typeof data.watchlist==='string'&&data.watchlist.length<=100?[...new Set(data.watchlist.toUpperCase().split(',').map(x=>x.trim()).filter(Boolean))]:[];
   if(!watchlist.length||watchlist.length>5||watchlist.some(x=>!supported(x)))return json({error:'invalid_watchlist'},400);
   // Validate the device ECDH key before storage.
   const p=Uint8Array.from(atob(s.keys.p256dh.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
   await crypto.subtle.importKey('raw',p,{name:'ECDH',namedCurve:'P-256'},false,[]);
   await env.DB.prepare('INSERT INTO device(id,subscription,watchlist,updated_at) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET subscription=excluded.subscription,watchlist=excluded.watchlist,updated_at=excluded.updated_at').bind(clean,watchlist.join(','),Date.now()).run();
   return json({ok:true,watchlist,monitoringScheduled:true});
  }
  if(path==='/api/push/status'){
   const device=await env.DB.prepare('SELECT watchlist,updated_at FROM device WHERE id=1 AND subscription=?').bind(clean).first();
   if(!device)return json({error:'not_enrolled'},404);
   return json({ok:true,watchlist:device.watchlist.split(','),scan:await monitorStatus(env.DB,device)});
  }
  if(path==='/api/push/remove'){
   await env.DB.prepare('DELETE FROM device WHERE id=1 AND subscription=?').bind(clean).run();return json({ok:true});
  }
  const row=await env.DB.prepare('SELECT subscription FROM device WHERE id=1 AND subscription=?').bind(clean).first();
  if(!row)return json({error:'not_enrolled'},404);
  // One test per minute globally, atomic even with simultaneous requests.
  const now=Date.now();
  const claim=await env.DB.prepare("INSERT INTO alerts(tag,created_at,lease_until) VALUES('manual-test',?,?) ON CONFLICT(tag) DO UPDATE SET created_at=excluded.created_at,lease_until=excluded.lease_until WHERE alerts.lease_until IS NULL OR alerts.lease_until<=?").bind(now,now+60000,now).run();
  if(claim?.meta?.changes!==1)return json({error:'wait_one_minute'},429);
  let res;
  try{
   res=await send(s,{type:'gracex-signal-v1',title:'GRACEX · Test notification',body:'Your phone can receive GRACEX alerts. Test only — no trading signal.',tag:'gracex-manual-test'},env);
  }catch(e){
   const stage=e instanceof PushDeliveryError&&['subscription','signing','encryption','transport'].includes(e.stage)?e.stage:'unknown';
   return json({error:'push_delivery_'+stage},502);
  }
  if(!res.ok)return json({error:'push_provider_rejected',providerStatus:res.status},502);
  return json({ok:true,acceptedByPushService:true});
 }catch{return json({error:'request_failed'},400)}
}
export default {
 async scheduled(_event,env,ctx){ctx.waitUntil(runCentral(env));ctx.waitUntil(runGold(env).catch(()=>{}));ctx.waitUntil(runTrial(env).catch(()=>{}));ctx.waitUntil(runPractice(env).catch(e=>console.warn('Paper training tick failed',e?.name)));},
 async fetch(req,env){
  if(new URL(req.url).pathname.startsWith('/api/'))return api(req,env);
  return env.ASSETS.fetch(req);
 }
};
