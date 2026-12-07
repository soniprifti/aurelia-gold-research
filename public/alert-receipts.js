'use strict';
(()=>{
 const button=document.getElementById('gx-receipts'),out=document.getElementById('gx-receipt-result');
 const describe=r=>{
  if(r.status==='accepted')return 'Accepted by push service. Phone display not confirmed.';
  if(r.status==='no_receipt')return r.inCurrentFilter?'No delivery receipt for this device.':'No delivery receipt; outside your current market filter.';
  if(r.status==='claimed')return 'Queued; no final delivery result was saved.';
  if(r.status==='http_404'||r.status==='http_410')return 'The push service reported an expired registration.';
  return 'Push service did not accept this alert.';
 };
 button.onclick=async()=>{
  button.disabled=true;out.textContent='Checking this device…';
  try{
   const token=localStorage.getItem('gx8-device-token');
   if(!navigator.serviceWorker||!token){out.textContent='Alerts are not set up on this browser.';return;}
   const reg=await navigator.serviceWorker.getRegistration('/');
   const sub=await reg?.pushManager.getSubscription();
   if(!sub){out.textContent='No alert subscription found on this device.';return;}
   const result=await fetch('/api/v2/receipts',{method:'POST',cache:'no-store',signal:AbortSignal.timeout(9000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({subscription:sub.toJSON()})});
   if(result.status===401){out.textContent='This browser is not registered for personal alerts. Use Enable or save my alerts.';return;}
   if(!result.ok)throw Error();
   const data=await result.json();out.replaceChildren();
   if(!data.receipts?.length){out.textContent='No recent confirmed robot alerts are available to check.';return;}
   const list=document.createElement('ul');
   for(const r of data.receipts){const line=document.createElement('li'),label=new Date(r.at).toISOString().slice(11,16)+' UTC';line.textContent=r.symbol+' · '+label+' · '+describe(r);list.append(line);}
   out.append(list);
  }catch{out.textContent='Could not check delivery right now. Try again when connected.';}
  finally{button.disabled=false;}
 };
})();
