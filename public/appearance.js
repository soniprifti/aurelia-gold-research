'use strict';
(()=>{
 const key='gracex-appearance-v1',root=document.documentElement;
 const color={day:'#edf3f2',night:'#090d12'};
 function apply(mode){
  const chosen=mode==='day'?'day':'night';
  root.dataset.gxAppearance=chosen;
  for(const meta of document.querySelectorAll('meta[name="theme-color"]'))meta.content=color[chosen];
  const toggle=document.getElementById('gx-day-mode'),label=document.getElementById('gx-appearance-label');
  if(toggle)toggle.checked=chosen==='day';
  if(label)label.textContent=chosen==='day'?'Day':'Night';
 }
 function saved(){try{return localStorage.getItem(key)}catch{return null}}
 apply(saved());
 document.addEventListener('DOMContentLoaded',()=>{
  apply(saved());
  document.getElementById('gx-day-mode')?.addEventListener('change',event=>{
   const chosen=event.target.checked?'day':'night';
   try{localStorage.setItem(key,chosen)}catch{}
   apply(chosen);
  });
 });
 window.addEventListener('storage',event=>{if(event.key===key)apply(event.newValue)});
})();
