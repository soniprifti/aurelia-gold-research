// GraceX tab motion: a liquid pill glides between dock tabs, a scan beam reads the new page, sections rise in order.
(()=>{
 const doc=document,root=doc.documentElement;
 const quiet=()=>root.dataset.gxMotion==='reduced'||matchMedia('(prefers-reduced-motion: reduce)').matches||doc.hidden;
 const nav=doc.querySelector('.gx-destinations');
 if(!nav)return;
 const pill=doc.createElement('i');pill.className='gx-tab-pill';pill.setAttribute('aria-hidden','true');nav.prepend(pill);
 const beam=doc.createElement('div');beam.className='gx-tab-beam';beam.setAttribute('aria-hidden','true');
 const chip=doc.createElement('span');chip.className='gx-tab-chip';beam.append(chip);doc.body.append(beam);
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
  const label=btn.querySelector('span')?.textContent.trim()||'';
  chip.textContent='GraceX · reading '+label;
  const all=tabs(),dir=all.indexOf(btn)>=all.indexOf(prev)?1:-1;
  beam.dataset.dir=dir>0?'down':'up';
  if(beam.animate){
   const h=innerHeight;
   anims.push(beam.animate([
    {opacity:0,transform:'translate3d(0,'+(dir>0?.06*h:.86*h)+'px,0)'},
    {opacity:1,offset:.18},
    {opacity:.85,offset:.7},
    {opacity:0,transform:'translate3d(0,'+(dir>0?.86*h:.06*h)+'px,0)'}
   ],{duration:620,easing:'cubic-bezier(.3,.6,.25,1)'}));
  }
  // The chart keeps its coordinate plane still for touch hit testing: only the beam passes over it.
  if(!page||page.id==='chart-page')return;
  const parts=[...page.querySelectorAll(':scope > main > *, :scope > main')].filter(e=>e.offsetParent&&e.getBoundingClientRect().top<innerHeight).slice(0,9);
  parts.forEach((el,i)=>{if(el.animate)anims.push(el.animate([
   {opacity:0,transform:'translate3d(0,12px,0)',filter:'blur(3px)'},
   {opacity:1,transform:'none',filter:'none'}
  ],{duration:360,delay:60+i*45,easing:'cubic-bezier(.2,.8,.2,1)',fill:'backwards'}));});
 }
 new MutationObserver(()=>{const b=current();if(b!==last){const prev=last;last=b;play(b,prev);}})
  .observe(nav,{subtree:true,attributes:true,attributeFilter:['aria-current']});
 addEventListener('resize',()=>place(current(),false));
 requestAnimationFrame(()=>place(last,false));
})();
