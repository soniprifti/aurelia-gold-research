'use strict';
(()=>{
 const button=document.getElementById('gx15-refresh'),status=document.getElementById('gx15-refresh-note');
 if(!button||!status)return;
 let pending=false,noticeTimer;
 function announce(message){
  clearTimeout(noticeTimer);
  status.textContent=message;status.classList.add('gx15-show');
  noticeTimer=setTimeout(()=>status.classList.remove('gx15-show'),3200);
 }
 button.addEventListener('click',async()=>{
  if(pending)return;
  const page=document.querySelector('.app-page.is-active')?.dataset.page;
  const detail={page,jobs:[]};
  pending=true;button.setAttribute('aria-busy','true');
  announce('Refreshing…');
  try{
   window.dispatchEvent(new CustomEvent('gracex:refresh-current-view',{detail}));
   const outcomes=await Promise.allSettled(detail.jobs);
   const refreshed=outcomes.length>0&&outcomes.every(result=>result.status==='fulfilled'&&result.value===true);
   announce(refreshed?'Refreshed here.':'Couldn’t refresh current data. You’re still in the same view.');
  }finally{pending=false;button.removeAttribute('aria-busy');}
 });
})();
