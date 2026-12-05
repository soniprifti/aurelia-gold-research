const CACHE = "aurelia-shell-v4";

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("aurelia-shell-") && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (request.method !== "GET" || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy)));
      }
      return response;
    } catch {
      const cached = await caches.match(request);
      if (cached) return cached;
      if (request.mode === "navigate") {
        return (await caches.match(new URL("./", scope).href)) || Response.error();
      }
      return Response.error();
    }
  })());
});

async function offerPushToVisiblePage(payload) {
  const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const page of pages.filter(client => client.visibilityState === "visible")) {
    const handled = await new Promise(resolve => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => finish(false), 1500);
      const finish = value => {
        clearTimeout(timer);
        channel.port1.close();
        resolve(value);
      };
      channel.port1.onmessage = message => finish(message.data?.handled === true);
      try { page.postMessage({ type: "AURELIA_PUSH", payload }, [channel.port2]); }
      catch { finish(false); }
    });
    if (handled) return true;
  }
  return false;
}

self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data?.json() || {}; }
  catch { payload = { body: event.data?.text() || "A new Aurelia market update is ready." }; }
  if (!["SIGNAL", "ENTRY", "TAKE_PROFIT", "STOP_LOSS"].includes(payload.type)) return;
  const url = payload.url || self.registration.scope;
  event.waitUntil((async () => {
    if (await offerPushToVisiblePage(payload)) return;
    await self.registration.showNotification(payload.title || "Aurelia market update", {
      body: payload.body || "Review the latest closed-candle setup.",
      icon: new URL("./icon-512.png", self.registration.scope).href,
      badge: new URL("./icon-512.png", self.registration.scope).href,
      tag: payload.tag || `aurelia-push-${Date.now()}`,
      data: { url },
    });
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = event.notification.data?.url || self.registration.scope;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (existing) {
      await existing.focus();
      if (existing.navigate) await existing.navigate(target);
    } else {
      await self.clients.openWindow(target);
    }
  })());
});
