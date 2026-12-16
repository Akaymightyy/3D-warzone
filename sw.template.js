/* Service worker. FILES (path -> content hash) is filled in at build time,
   so an update only re-downloads the files that actually changed. */
const FILES = __FILES__;
const CACHE = 'overgrown';
const keyFor = (path) => `${path}?v=${FILES[path]}`;
const SHELL = Object.keys(FILES).filter((p) => !p.startsWith('/models/'));

async function store(path) {
  const cache = await caches.open(CACHE);
  if (await cache.match(keyFor(path))) return;
  const res = await fetch(path, { cache: 'no-cache' });
  if (res.ok) await cache.put(keyFor(path), res);
}

self.addEventListener('install', (e) => {
  e.waitUntil(Promise.all(SHELL.map(store)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const keep = new Set(Object.keys(FILES).map((p) => new URL(keyFor(p), location.origin).href));
    for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
    await self.clients.claim();
  })());
});

// the page asks for the big models once the game has loaded
self.addEventListener('message', (e) => {
  if (e.data !== 'save-offline') return;
  e.waitUntil((async () => {
    for (const path of Object.keys(FILES)) await store(path).catch(() => {});
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;

  if (e.request.mode === 'navigate') {
    // newest page when online, saved page when offline
    e.respondWith(fetch(e.request).catch(async () =>
      (await caches.open(CACHE)).match(keyFor('/index.html'))));
    return;
  }
  if (!FILES[url.pathname]) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(keyFor(url.pathname));
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok) e.waitUntil(cache.put(keyFor(url.pathname), res.clone()).catch(() => {}));
    return res;
  })());
});
