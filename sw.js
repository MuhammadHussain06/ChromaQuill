// Offline support. Online, every request goes to the network first, so the app is never served
// stale; the cached copy is only used when the network can't be reached.
const CACHE = 'colourpencil';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const own = url.origin === location.origin;
  const fonts = /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!own && !fonts) return; // APIs (synonyms, proofreading, Spotify) always go straight to the network

  if (fonts) {
    // Fonts never change at a given URL, so the cached copy is fine.
    e.respondWith(caches.open(CACHE).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }));
    return;
  }

  e.respondWith((async () => {
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
      return res;
    } catch {
      const hit = await caches.match(req, { ignoreSearch: url.pathname.endsWith('.html') || url.pathname.endsWith('/') });
      return hit || caches.match('./');
    }
  })());
});
