// GraceX tab motion: a liquid pill glides between dock tabs and the new page slides in from the side it lives on.
(()=>{
 const doc=document,root=doc.documentElement;
 const quiet=()=>root.dataset.gxMotion==='reduced'||matchMedia('(prefers-reduced-motion: reduce)').matches||doc.hidden;
 const nav=doc.querySelector('.gx-destinations');
 if(!nav)return;
 const pill=doc.createElement('i');pill.className='gx-tab-pill';pill.setAttribute('aria-hidden','true');nav.prepend(pill);
 const tabs=()=>[...nav.querySelectorAll(':scope > button')];
 const current=()=>nav.querySelector(':scope > button[aria-current="page"]');
 let last=current(),anims=[];
 function place(btn,animate){
  if(!btn){pill.style.opacity='0';return null;}
  const n=nav.getBoundingClientRect(),r=btn.getBoundingClientRect();
  const x=r.left-n.left,w=r.width;
  pill.style.top=(r.top-n.top)+'px';pill.style.height=r.height+'px';
  const from=pill.dataset.x?{x:+pill.dataset.x,w:+pill.dataset.w}:null;
  pill.style.opacity='1';pill.style.width=w+'px';pill.style.transform='translate3d('+x+'px,0,0)';
  pill.dataset.x=x;pill.dataset.w=w;
  if(!animate||!from||!pill.animate||from.x===x)return null;
  // Stretch across both tabs first, then settle on the new one: reads as liquid, not a slide.
  const left=Math.min(from.x,x),span=Math.max(from.x+from.w,x+w)-left;
  return pill.animate([
   {transform:'translate3d('+from.x+'px,0,0)',width:from.w+'px'},
   {transform:'translate3d('+left+'px,0,0) scaleY(.82)',width:span+'px',offset:.45},
   {transform:'translate3d('+x+'px,0,0)',width:w+'px'}
  ],{duration:420,easing:'cubic-bezier(.2,.8,.2,1)'});
 }
 function play(btn,prev){
  for(const a of anims)a.cancel();anims=[];
  const a=place(btn,!quiet());if(a)anims.push(a);
  if(quiet()||!btn||btn===prev)return;
  const page=doc.getElementById(btn.getAttribute('aria-controls'));
  const all=tabs(),dir=all.indexOf(btn)>=all.indexOf(prev)?1:-1;
  const body=page?.querySelector(':scope > main')||page;
  if(!body?.animate)return;
  // Tabs to the right slide in from the right, tabs to the left from the left: the page moves the way the dock does.
  anims.push(body.animate([
   {opacity:0,transform:'translate3d('+dir*36+'px,0,0)'},
   {opacity:1,transform:'none'}
  ],{duration:300,easing:'cubic-bezier(.22,.9,.3,1)'}));
 }
 new MutationObserver(()=>{const b=current();if(b!==last){const prev=last;last=b;play(b,prev);}})
  .observe(nav,{subtree:true,attributes:true,attributeFilter:['aria-current']});
 addEventListener('resize',()=>place(current(),false));
 requestAnimationFrame(()=>place(last,false));
})();
