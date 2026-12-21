// Animate only to coordinates supplied by the chart, never simulate prices or fills.
(()=>{
 const host=document.getElementById('gx-cockpit'),page=document.getElementById('home-page');
 const screen=host?.querySelector('.gxc-screen'),pilot=screen?.querySelector('.gxc-pilot'),trail=screen?.querySelector('.gxc-flight-path');
 if(!screen||!page||!pilot||!trail)return;
 const line=trail.querySelector('path'),beam=trail.querySelector('line'),rings=trail.querySelectorAll('circle');
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),shown=()=>!page.hidden&&!document.hidden;
 let shotTimer=0,flight,data,index=0,visible=false,last=null;
 const location=p=>'translate('+p.x+'px,'+p.y+'px) translate(-50%,-50%) scale(.80)';
 const attr=(node,values)=>Object.entries(values).forEach(([k,v])=>node.setAttribute(k,String(v)));
 function clear(){
  flight?.cancel();line.removeAttribute('d');last=null;pilot.classList.remove('gxc-ready');
  trail.classList.remove('gxc-locked','gxc-travel');delete screen.dataset.pilotTarget;
 }
 function render(move){
  if(!visible||!shown()||!data?.points.length){clear();return}
  const {width,height,points}=data,focus=points[index%points.length];
  const min=29,max=Math.max(min,width-105);
  const to={x:Math.max(min,Math.min(max,focus.x+(focus.x>max-55?-47:47))),
   y:Math.max(30,Math.min(height-41,focus.y+(focus.y<height*.45?32:-32)))};
  if(!move&&flight?.playState==='running')return;
  attr(beam,{x1:to.x,y1:to.y,x2:focus.x,y2:focus.y});
  rings.forEach(r=>attr(r,{cx:focus.x,cy:focus.y}));
  trail.classList.add('gxc-locked');
  screen.dataset.pilotTarget=focus.label;
  if(last&&Math.hypot(last.x-to.x,last.y-to.y)<.6)return;
  const p=pilot.getBoundingClientRect(),b=screen.getBoundingClientRect();
  const from=last?{x:p.left+p.width/2-b.left-screen.clientLeft,y:p.top+p.height/2-b.top-screen.clientTop}:null;
  flight?.cancel();pilot.style.transform=location(to);pilot.classList.add('gxc-ready');last=to;
  if(!move||!from||reduced.matches||typeof pilot.animate!=='function')return;
  const mid={x:(from.x+to.x)/2,y:Math.max(28,(from.y+to.y)/2-15)};
  line.setAttribute('d','M'+from.x+' '+from.y+' Q'+mid.x+' '+mid.y+' '+to.x+' '+to.y);
  trail.classList.remove('gxc-travel');void trail.getBoundingClientRect();trail.classList.add('gxc-travel');
  flight=pilot.animate([from,mid,to].map(p=>({transform:location(p)})),{duration:870,easing:'cubic-bezier(.23,.55,.31,1)'});
  flight.onfinish=()=>render(false);
 }
 window.addEventListener('gracex:chart-pilot',e=>{
  const next=e.detail,changed=data?.key!==next.key;
  if(changed)index=0;
  data=next;render(changed);
 });
 setInterval(()=>{if(!shown()||!visible||reduced.matches||(data?.points.length??0)<2)return;index++;render(true)},3100);
 window.addEventListener('gracex:cockpit-pulse',e=>{
  if(!shown()||!visible)return;
  clearTimeout(shotTimer);delete host.dataset.shot;void pilot.offsetWidth;host.dataset.shot=e.detail.kind;
  shotTimer=setTimeout(()=>delete host.dataset.shot,1650);
 });
 new IntersectionObserver(([e])=>{visible=e.isIntersecting;host.dataset.gxVisible=String(visible&&shown());render(false)}).observe(screen);
 const sync=()=>{host.dataset.gxVisible=String(visible&&shown());render(false)};
 new MutationObserver(sync).observe(page,{attributes:true,attributeFilter:['hidden']});
 document.addEventListener('visibilitychange',sync);
 reduced.addEventListener?.('change',()=>{flight?.cancel();render(false)});
})();
