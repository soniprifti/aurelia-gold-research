// Purely decorative renderer. A data event only changes the pulse/color, never any ledger result.
(()=>{
 const app=document.getElementById('gx-cockpit'),home=document.getElementById('home-page'),canvas=document.getElementById('gxc-orb');
 if(!app||!home||!canvas)return;
 const ctx=canvas.getContext('2d');if(!ctx)return;
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const hues={scan:[177,148,255],setup:[255,189,133],risk:[255,157,204],fill:[104,255,200],review:[201,167,255]};
 const dots=Array.from({length:326},(_,i)=>{
  const h=1-2*(i+.5)/326,r=Math.sqrt(1-h*h),theta=i*2.39996322972865;
  return [Math.cos(theta)*r,h,Math.sin(theta)*r];
 });
 let t0=0,frame=0,w=0,h=0,pulse=-Infinity,last=0,inView=true;
 const run=()=>inView&&!document.hidden&&!home.hidden;
 function size(){
  const W=canvas.clientWidth,H=canvas.clientHeight;
  if(!W||!H)return;
  w=W;h=H;const d=Math.min(devicePixelRatio||1,2);
  canvas.width=W*d;canvas.height=H*d;ctx.setTransform(d,0,0,d,0,0);
 }
 function tick(t){
  frame=0;if(!run()||!w||!h)return;
  if(!t0)t0=t;
  if(t-last<34&&!reduce.matches){frame=requestAnimationFrame(tick);return}last=t;
  const time=reduce.matches?0:(t-t0)*.00029,energy=reduce.matches?0:Math.max(0,1-(t-pulse)/1000);
  const R=Math.min(w,h)*.354,cx=w/2,cy=h/2,co=Math.cos(time),si=Math.sin(time),tilt=.35;
  const rgb=(hues[app.dataset.phase]||hues.scan).join(',');
  ctx.clearRect(0,0,w,h);
  const halo=ctx.createRadialGradient(cx,cy,R*.16,cx,cy,R*1.34);
  halo.addColorStop(0,'rgba('+rgb+','+(.13+.12*energy)+')');halo.addColorStop(.72,'rgba('+rgb+',.08)');halo.addColorStop(1,'rgba('+rgb+',0)');
  ctx.fillStyle=halo;ctx.fillRect(0,0,w,h);
  const projected=dots.map(([x,y,z])=>{
   const a=co*x-si*z,b=si*x+co*z,Y=y*Math.cos(tilt)-b*Math.sin(tilt),Z=y*Math.sin(tilt)+b*Math.cos(tilt);
   return [cx+a*R,cy+Y*R,Z]
  });
  ctx.lineWidth=.55;
  for(let i=0;i<projected.length-13;i+=3){
   const a=projected[i],b=projected[i+13];if(Math.hypot(a[0]-b[0],a[1]-b[1])>R*.43||a[2]<-.28||b[2]<-.28)continue;
   ctx.strokeStyle='rgba('+rgb+','+(.14+.23*energy)+')';ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
  }
  for(let i=0;i<projected.length;i++){
   const [x,y,z]=projected[i],depth=(z+1)/2;
   ctx.fillStyle='rgba('+rgb+','+(Math.min(.98,.18+depth*.67+energy*.17))+')';ctx.beginPath();ctx.arc(x,y,.55+depth*.7+(i%27===0?.4:0),0,7);ctx.fill();
  }
  if(!reduce.matches)frame=requestAnimationFrame(tick);
 }
 function start(){if(!run())return;if(!w)size();if(!frame)frame=requestAnimationFrame(tick)}
 function halt(){if(frame)cancelAnimationFrame(frame);frame=0;}
 window.addEventListener('gracex:cockpit-pulse',()=>{pulse=performance.now();const box=app.querySelector('.gxc-chamber');if(box){box.classList.remove('gxc-activated');requestAnimationFrame(()=>box.classList.add('gxc-activated'))}start()});
 new ResizeObserver(()=>{size();start()}).observe(canvas);
 if(typeof IntersectionObserver==='function')new IntersectionObserver(([v])=>{inView=v.isIntersecting;if(run())start();else halt()}).observe(canvas);
 new MutationObserver(()=>{if(run())start();else halt()}).observe(home,{attributes:true,attributeFilter:['hidden']});
 document.addEventListener('visibilitychange',()=>{if(run())start();else halt()});
 reduce.addEventListener?.('change',()=>{halt();start()});
 size();start();
})();
