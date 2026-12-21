(()=>{
 const host=document.getElementById('gx-cockpit'),page=document.getElementById('home-page');
 const pilot=host?.querySelector('.gxc-pilot'),trail=host?.querySelector('.gxc-flight-path'),line=document.getElementById('gxc-flight-line');
 if(!page||!pilot||!trail||!line)return;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),canMove=typeof pilot.animate==='function';
 const route={scan:'pulse',setup:'chart',risk:'chart',fill:'chart',focus:'chart',review:'journal'};
 const shown=()=>!page.hidden&&!document.hidden;
 let station='home', flight=null, ret=0;
 function locate(name){
  const a=host.querySelector('[data-gx-dock="'+name+'"]')?.getBoundingClientRect(),b=host.getBoundingClientRect();
  if(!a||!b.width)return null;
  // Keep the actor docked outside the canvas and interactive controls.
  return {x:a.left-b.left-host.clientLeft,y:a.top-b.top-host.clientTop,k:name==='home'?.66:.62};
 }
 const place=p=>'translate('+p.x+'px,'+p.y+'px) translate(-50%,-50%) scale('+p.k+')';
 function target(name,animate){
  if(!shown())return;
  const to=locate(name);if(!to)return;
  clearTimeout(ret);
  const b=host.getBoundingClientRect(),a=pilot.getBoundingClientRect();
  const start=pilot.classList.contains('gxc-ready')?{x:a.left+a.width/2-b.left-host.clientLeft,y:a.top+a.height/2-b.top-host.clientTop,k:a.width/pilot.offsetWidth}:to;
  const shift=Math.abs(start.x-to.x)+Math.abs(start.y-to.y);
  flight?.cancel();station=name;pilot.dataset.route=name;
  pilot.style.transform=place(to);pilot.classList.add('gxc-ready');
  if(!animate||reduced.matches||!canMove||shift<3)return;
  const bend=(start.x+to.x)/2, crest=Math.min(start.y,to.y)-20;
  const at=t=>{
   const a=1-t;
   return {x:a*a*start.x+2*a*t*bend+t*t*to.x,y:a*a*start.y+2*a*t*crest+t*t*to.y,k:a*start.k+t*to.k};
  };
  line.setAttribute('d','M'+start.x+' '+start.y+' Q'+bend+' '+crest+' '+to.x+' '+to.y);
  trail.classList.remove('gxc-travel');void trail.getBoundingClientRect();trail.classList.add('gxc-travel');
  flight=pilot.animate(Array.from({length:9},(_,i)=>({transform:place(at(i/8))})),{duration:name==='home'?910:750,easing:'cubic-bezier(.25,.52,.26,1)'});
 }
 let sceneTimer=0;
 function receive(e){
  if(!shown()||host.dataset.gxVisible!=='true')return;
  const end=route[e.detail?.kind];if(!end)return;
  const kind=e.detail.kind;
  clearTimeout(sceneTimer);delete host.dataset.shot;void pilot.offsetWidth;host.dataset.shot=kind;
  sceneTimer=setTimeout(()=>delete host.dataset.shot,1650);
  target(end,true);
  ret=setTimeout(()=>target('home',true),2200);
 }
 function sync(){
  if(shown())target(station,false);
  else{clearTimeout(ret);flight?.cancel();station='home';trail.classList.remove('gxc-travel')}
 }
 window.addEventListener('gracex:cockpit-pulse',receive);
 new ResizeObserver(()=>{
  if(shown()&&flight?.playState!=='running'){
   const p=locate(station);if(p){pilot.style.transform=place(p);pilot.classList.add('gxc-ready')}
  }
 }).observe(host);
 new IntersectionObserver(([e])=>{
  host.dataset.gxVisible=String(e.isIntersecting&&shown());
  if(e.isIntersecting&&shown()&&!pilot.classList.contains('gxc-ready'))target('home',false);
  if(!e.isIntersecting){clearTimeout(ret);flight?.cancel();station='home';trail.classList.remove('gxc-travel');const p=locate(station);if(p)pilot.style.transform=place(p)}
 }).observe(host);
 new MutationObserver(sync).observe(page,{attributes:true,attributeFilter:['hidden']});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)host.dataset.gxVisible='false';else host.dataset.gxVisible=String(host.getBoundingClientRect().bottom>0&&host.getBoundingClientRect().top<innerHeight);sync()});
 reduced.addEventListener?.('change',()=>{flight?.cancel()});
 sync();
})();
