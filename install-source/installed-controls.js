'use strict';
const version='__GRACEX_VERSION__'; // set by install-workspace.mjs from the published release version
const check=document.getElementById('installed-update');
const notice=document.getElementById('installed-update-note');
if('serviceWorker' in navigator&&isSecureContext){
 navigator.serviceWorker.register('/gracex-sw.js',{scope:'/',updateViaCache:'none'}).catch(()=>{});
}
let next=null;
function newer(a,b){
 const x=a.split('.').map(Number),y=b.split('.').map(Number);
 const i=x.findIndex((n,j)=>n!==y[j]);return i>=0&&x[i]>y[i];
}
check?.addEventListener('click',async()=>{
 if(next){
  const url=new URL('/index.html',location.origin),current=new URL(location.href);
  const signal=current.searchParams.get('signal');
  if(signal&&/^(gx8-|gx9-watch-)[A-Za-z0-9-]{5,110}$/.test(signal))url.searchParams.set('signal',signal);
  if(/^#[a-z][a-z-]{0,30}$/.test(current.hash))url.hash=current.hash;
  url.searchParams.set('v',next);location.assign(url);return;
 }
 check.disabled=true;notice.textContent='Checking for an update…';
 try{
  const r=await fetch('/release.json',{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error();
  const {version:v,path}=await r.json();
  if(typeof v!=='string'||!/^\d{4}\.\d{2}\.\d{2}\.\d+$/.test(v)||path!=='index.html')throw Error();
  if(newer(v,version)){next=v;notice.textContent='Version '+v+' is available.';check.textContent='Apply update';}
  else notice.textContent='You have the latest published version: '+version;
 }catch{notice.textContent='Could not check for updates. Nothing was changed.';}
 finally{check.disabled=false;}
});
