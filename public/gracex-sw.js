/* Network-first: no fetch handler or cache for market data. */
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
const validId=id=>typeof id==='string'&&/^(gx8-|gx9-watch-)[A-Z0-9a-z-]{5,110}$/.test(id);
self.addEventListener('push',e=>{
 let data;try{data=e.data?.json()}catch{return}
 if(!data||data.type!=='gracex-signal-v1'||typeof data.title!=='string'||typeof data.body!=='string'||typeof data.tag!=='string')return;
 e.waitUntil(self.registration.showNotification(data.title.slice(0,100),{
  body:data.body.slice(0,450),tag:data.tag.slice(0,120),
  icon:new URL('icon-512.png',self.registration.scope).href,
  data:{id:validId(data.signalId)?data.signalId:null,gold:data.tag==='gracex-aurum'}
 }));
});
self.addEventListener('notificationclick',e=>{
 e.notification.close();
 e.waitUntil((async()=>{
  const id=e.notification.data?.id,target=new URL(e.notification.data?.gold?'gold.html':'index.html',self.registration.scope);
  if(validId(id))target.searchParams.set('signal',id);
  for(const c of await self.clients.matchAll({type:'window',includeUncontrolled:true})){
   const current=new URL(c.url);
   if(current.origin===target.origin&&[target.pathname,new URL(self.registration.scope).pathname].includes(current.pathname)){
    if(validId(id))c.postMessage({type:'gracex-open-signal',id});
    await c.focus();return;
   }
  }
  await self.clients.openWindow(target.href);
 })());
});
