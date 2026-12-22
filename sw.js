/* 새로 올린 화면이 바로 보이도록 인터넷에서 먼저 받고, 안 되면 저장해 둔 것을 쓴다.
   같은 주소의 다른 앱 캐시는 건드리지 않는다. 구글 요청은 여기서 다루지 않는다. */
const CACHE = 'my-planner-v1';
const CORE = ['./', 'style.css', 'app.js', 'vendor/qrcode.js', 'server/Code.gs', 'manifest.webmanifest', 'icons/icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('my-planner-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const q = e.request;
  if (q.method !== 'GET' || new URL(q.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const r = await fetch(q, { cache: 'no-cache', signal: AbortSignal.timeout(5000) });
      if (r.ok) await c.put(q, r.clone());
      return r;
    } catch { return await c.match(q, { ignoreSearch: true }) || (q.mode === 'navigate' && await c.match('./')) || Response.error(); }
  })());
});
