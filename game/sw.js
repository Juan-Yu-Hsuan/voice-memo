// 踏霧行的離線備援：先抓網路上的新版，訊號不好才用手機裡的上一份。只管這個資料夾。
const C = 'taowuxing-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url); if (r.method !== 'GET') return;
  const page = r.mode === 'navigate' && u.origin === location.origin, font = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname); if (!page && !font) return;
  const key = page ? self.registration.scope : r.url;
  e.respondWith((async () => {
    const c = await caches.open(C), old = await c.match(key); if (font && old) return old;
    const net = fetch(r, page ? { cache: 'no-cache' } : undefined).then(async x => { if (x.ok) await c.put(key, x.clone()); return x; });
    if (!old) return net; net.catch(() => { });
    return Promise.race([net.catch(() => old), new Promise(s => setTimeout(() => s(old), 5000))]);
  })());
});
