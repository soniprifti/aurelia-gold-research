/* Runs before the first body paint so the workspace never flashes under a late splash. */
(() => {
 const root=document.documentElement,url=new URL(location.href);
 const navigation=performance.getEntriesByType('navigation')[0];
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 if(document.hidden||motion.matches||(navigation&&navigation.type!=='navigate')||url.searchParams.has('signal')||(url.hash&&url.hash!=='#home'))return;
 const flag='data-gx-opening';
 const close=()=>root.removeAttribute(flag);
 root.setAttribute(flag,'');
 document.addEventListener('animationend',event=>{
  if(event.target.id==='gx-launch'&&event.animationName==='gx-launch-release')close();
 });
 document.addEventListener('visibilitychange',()=>{if(document.hidden)close();});
 window.addEventListener('pagehide',close,{once:true});
 setTimeout(close,1100);
})();
