export function refreshPull(dx,dy){
 return dy>8&&dy>Math.abs(dx)*1.35?Math.min(84,dy*.52):0;
}
export function bindGestureRefresh({doc,refresh,current}){
 const win=doc.defaultView,frame=doc.querySelector('.frame'),pill=doc.getElementById('gx-refresh-pull'),label=pill.querySelector('span');
 const skip='button,a,input,select,textarea,summary,[contenteditable],[role=button],dialog,.dock,.plot,.chart-well,.gx-scroll-strip,.chart-intervals,.tech-timeframes,.quick-pick,[popover]';
 const visibleOverlay=()=>doc.querySelector('dialog[open],:popover-open');
 let anchor=null,busy=false,timer=0;
 const paint=(state,amount=0)=>{
  pill.dataset.state=state;pill.style.setProperty('--pull',amount+'px');
  label.textContent=({idle:'',pull:'Pull to refresh',ready:'Release to refresh',busy:'Refreshing GRACEX',done:'Refreshed',partial:'Some data unavailable',fail:'Could not refresh'})[state];
 };
 const cancel=()=>{anchor=null;if(!busy&&['pull','ready'].includes(pill.dataset.state))paint('idle');};
 async function run(){
  if(busy)return;
  busy=true;win.clearTimeout(timer);paint('busy',44);
  let state='fail';
  try{state=await refresh();}catch{}
  busy=false;paint(['done','partial'].includes(state)?state:'fail',44);
  timer=win.setTimeout(()=>paint('idle'),1800);
 }
 frame.addEventListener('touchstart',e=>{
  cancel();if(busy||e.touches.length!==1||win.scrollY>1||e.target.closest(skip)||visibleOverlay())return;
  const t=e.touches[0];if(t.clientX<24||t.clientX>win.innerWidth-24)return;
  anchor={id:t.identifier,x:t.clientX,y:t.clientY,page:current(),amount:0};
 },{passive:true});
 frame.addEventListener('touchmove',e=>{
  if(!anchor)return;
  const t=e.touches[0];
  if(e.touches.length!==1||t.identifier!==anchor.id||win.scrollY>1||current()!==anchor.page||visibleOverlay()){cancel();return;}
  const dx=t.clientX-anchor.x,dy=t.clientY-anchor.y;
  if(!anchor.amount&&(dy<-7||Math.abs(dx)>11&&Math.abs(dx)>=dy)){cancel();return;}
  const amount=refreshPull(dx,dy);
  if(amount||anchor.amount){
   if(e.cancelable)e.preventDefault();
   anchor.amount=amount;paint(amount>=49?'ready':amount?'pull':'idle',amount);
  }
 },{passive:false});
 // A pull reloads the whole app like any browser refresh: newest version, fresh data, same page and market.
 const reload=()=>{if(busy)return;busy=true;paint('busy',44);win.setTimeout(()=>win.location.reload(),140);};
 frame.addEventListener('touchend',()=>{
  const ready=anchor?.amount>=49&&current()===anchor.page;cancel();if(ready)reload();
 },{passive:true});
 frame.addEventListener('touchcancel',cancel,{passive:true});
 doc.getElementById('gx-refresh-keyboard').addEventListener('click',reload);
 return run;
}
