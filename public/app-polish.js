'use strict';
(()=>{
 const el=id=>document.getElementById(id);
 const dialog=el('gx-runtime-sheet');
 if(!dialog)return;
 const put=(id,message)=>{const target=el(id);if(target&&target.textContent!==message)target.textContent=message};
 function paintFeed(){
  if(!dialog.open)return;
  put('gx16-feed-shared',el('gx9-scan')?.textContent||'Waiting for the scanner to report.');
  const summary=[el('gx9-coverage')?.textContent,el('gx13-activity')?.textContent].filter(Boolean);
  put('gx16-feed-counts',summary.join(' · '));
  const selected=el('instrument-title')?.textContent||'No market selected';
  const status=el('gx11-market-status')?.textContent||'Checking market';
  put('gx16-feed-local',selected+' · '+status);
  put('gx16-feed-reason',el('gx11-market-reason')?.textContent||'Waiting for fresh market data.');
 }
 new MutationObserver(paintFeed).observe(dialog,{attributes:true,attributeFilter:['open']});
 const obs=new MutationObserver(paintFeed);
 for(const id of ['gx9-scan','gx9-coverage','gx13-activity','instrument-title','gx11-market-status','gx11-market-reason']){
  const target=el(id);if(target)obs.observe(target,{childList:true,characterData:true,subtree:true});
 }
})();
