'use strict';
(()=>{
 const back=[...document.querySelectorAll('header a')].find(a=>/^back\b/i.test(a.textContent.trim()));
 if(!back)return;
 let start=null;
 document.addEventListener('touchstart',e=>{
  start=null;if(e.touches.length!==1||e.target.closest('button,a,input,textarea,select,summary'))return;
  const t=e.touches[0];if(t.clientX<20||t.clientX>60)return;
  start={x:t.clientX,y:t.clientY,id:t.identifier,at:performance.now()};
 },{passive:true});
 document.addEventListener('touchcancel',()=>{start=null;},{passive:true});
 document.addEventListener('touchend',e=>{
  const s=start;start=null;if(!s||performance.now()-s.at>700)return;
  const t=[...e.changedTouches].find(t=>t.identifier===s.id);if(!t)return;
  const dx=t.clientX-s.x,dy=t.clientY-s.y;
  if(dx>86&&dx>Math.abs(dy)*1.8)back.click();
 },{passive:true});
})();
