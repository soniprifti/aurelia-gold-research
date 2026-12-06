'use strict';
(()=>{
 const id=x=>document.getElementById(x),status=x=>id('status').textContent=x;
 let reg=null,key=null,busy=false;
 const unlock=()=>{for(const x of ['enroll','test','health','remove'])id(x).disabled=busy||!reg||!key;};
 const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
 async function call(action,sub,owner){
  const r=await fetch('/api/push/'+action,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','Authorization':'Bearer '+owner},body:JSON.stringify({subscription:sub.toJSON(),watchlist:id('watch').value})});
  const d=await r.json();
  if(!r.ok)throw Error(d.error==='not_authorized'?'Incorrect owner code.':d.error==='wait_one_minute'?'Wait one minute before another test.':d.error==='not_enrolled'?'Register this phone first.':d.error==='invalid_watchlist'?'Choose up to five supported markets.':d.error==='push_provider_rejected'?'Push service rejected the message (HTTP '+d.providerStatus+').':'Server could not complete this request: '+(d.error||r.status));
  return d;
 }
 async function action(name){
  if(busy||!reg||!key)return;
  const owner=id('owner').value.trim();
  if(!/^[A-Za-z0-9_-]{43}$/.test(owner)){status('Paste your saved owner code first.');return}
  busy=true;unlock();
  try{
   if(name==='enroll'){
    const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
    if(permission!=='granted')throw Error('Notification permission: '+permission+'. Open this screen from the installed GRACEX app and enable Android notifications for GRACEX.');
    if(!confirm('Register this device? This replaces any previous GRACEX phone registration.'))return;
   }
   let sub=await reg.pushManager.getSubscription();
   if(name==='enroll'){
    if(sub){
     const old=sub.options.applicationServerKey;
     if(!old||new Uint8Array(old).length!==key.length||new Uint8Array(old).some((v,i)=>v!==key[i]))throw Error('Existing push subscription uses a different key. Remove it before registering.');
    }
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
   }
   if(!sub)throw Error('No subscription on this device. Register first.');
   const result=await call(name==='health'?'status':name,sub,owner);
   if(name==='remove'){await sub.unsubscribe();status('Phone registration removed.');}
   else if(name==='enroll')status('Phone registered for '+result.watchlist.join(', ')+'. Background scanning is scheduled. Check scanner status after a full rotation; initial scan establishes a baseline.');
   else if(name==='health'){
    const scans=new Map((result.scan||[]).map(r=>[r.symbol,r]));
    id('watch').value=result.watchlist.join(',');
    const lines=result.watchlist.map(symbol=>{const r=scans.get(symbol);if(!r)return symbol+' · waiting for first scan';const age=Math.max(0,Math.floor((Date.now()-r.checked_at)/60000));const m=r.summary;const fmt=n=>Number.isFinite(n)?n.toFixed(2):'—';return symbol+' · '+(r.recent?'':'NOT RECENT · ')+r.state.replaceAll('_',' ')+' · '+age+' min ago'+(r.state==='ready'?' · last signal '+(r.side||'none'):'')+(r.delivery?'\nLast alert: '+r.delivery.replaceAll('_',' '):'')+(m?'\n'+(r.state==='ready'?'':'Last available ')+'historical paper replay: '+m.closed+' closed, '+m.wins+' wins, '+m.losses+' losses; win rate '+fmt(m.winRate)+'%; total '+fmt(m.totalR)+'R; drawdown '+fmt(m.maxDrawdownR)+'R.':'');});
    status('Server scan status (not a delivery guarantee)\n\n'+lines.join('\n\n')+'\n\nHistorical replay uses default GRACEX strategy settings, not your device journal or actual robot returns. No live trades.');
   }
   else status('Push service accepted the test. Check your phone notifications. Actual arrival is not guaranteed by this response.');
  }catch(e){status(e.message||'Request failed.')}
  finally{busy=false;unlock()}
 }
 for(const [button,name] of [['enroll','enroll'],['test','test'],['health','health'],['remove','remove']])id(button).addEventListener('click',()=>action(name));
 (async()=>{
  try{
   if(!isSecureContext||!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window))throw Error('Push unavailable here. Open in Chrome or the installed iPhone web app.');
   const response=await fetch('/api/push-key',{cache:'no-store'});if(!response.ok)throw Error('Server public key unavailable.');
   key=bytes((await response.json()).publicKey);
   if(key.length!==65||key[0]!==4)throw Error('Invalid server key.');
   await navigator.serviceWorker.register('/gracex-sw.js',{scope:'/',updateViaCache:'none'});
   reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Service worker not ready. Reopen in Chrome.')),12000))]);
   status('Ready. Notification permission: '+Notification.permission+'. App mode: '+((matchMedia('(display-mode: standalone)').matches||navigator.standalone===true)?'installed':'browser')+'. Paste your owner code to check scanner status or register this phone.');unlock();
  }catch(e){status(e.message||'Setup unavailable.')}
 })();
 window.addEventListener('pagehide',()=>{id('owner').value=''});
})();
