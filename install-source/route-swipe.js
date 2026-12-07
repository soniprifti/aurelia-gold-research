const list=['home','chart','watchlist','signals','paper'];
export function routeSwipeTarget(x,y,current){
 const index=list.indexOf(current);
 if(index<0||Math.abs(x)<82||Math.abs(x)<Math.abs(y)*1.7)return null;
 return list[index+(x<0?1:-1)]||null;
}
export function installRouteSwipe(doc,navigate,current){
 const frame=doc.querySelector('.frame');let gesture=null;if(!frame)return;
 const protectedZone='button,a,input,select,textarea,summary,[role=button],[contenteditable],svg,.plot,.desk,.quick-pick,.gx-scroll-strip,.tech-timeframes,dialog,.dock';
 frame.addEventListener('touchstart',e=>{
  gesture=null;if(e.touches.length!==1||e.target.closest(protectedZone)||doc.querySelector('dialog[open]'))return;
  const t=e.touches[0],win=doc.defaultView;if(t.clientX<24||t.clientX>win.innerWidth-24)return;
  gesture={x:t.clientX,y:t.clientY,id:t.identifier,at:performance.now()};
 },{passive:true});
 frame.addEventListener('touchcancel',()=>{gesture=null;},{passive:true});
 frame.addEventListener('touchend',e=>{
  const g=gesture;gesture=null;if(!g||performance.now()-g.at>720)return;
  const t=[...e.changedTouches].find(t=>t.identifier===g.id);if(!t)return;
  const hit=routeSwipeTarget(t.clientX-g.x,t.clientY-g.y,current());
  if(hit)navigate(hit,{focus:false});
 },{passive:true});
}
