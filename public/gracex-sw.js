/* A fresh hosted scope only; does not replace the current production service worker. */
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
// Deliberately no fetch handler or caches: published HTML and provider data stay network-first.
self.addEventListener('push',e=>{let data;try{data=e.data?.json()}catch{return}if(!data||data.type!=='gracex-signal-v1'||typeof data.title!=='string'||typeof data.body!=='string'||typeof data.tag!=='string')return;e.waitUntil(self.registration.showNotification(data.title.slice(0,100),{body:data.body.slice(0,450),tag:data.tag.slice(0,120),icon:new URL('icon-512.png',self.registration.scope).href,data:{url:new URL('index.html#trade',self.registration.scope).href}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{const target=new URL('index.html#trade',self.registration.scope);for(const c of await self.clients.matchAll({type:'window',includeUncontrolled:true})){if(c.url.startsWith(self.registration.scope)){await c.focus();return}}await self.clients.openWindow(target.href)})())});
