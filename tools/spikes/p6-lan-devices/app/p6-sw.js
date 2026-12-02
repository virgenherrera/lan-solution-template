const CACHE = 'p6-plugins-v1';
const PRECACHE = [
  '/plugins/p6/index.html',
  '/plugins/acme-remote/7c41e0d2/remoteEntry.json',
  '/plugins/acme-remote/7c41e0d2/widget.js',
];
const NETWORK_PROBE = '/plugins/p6/probe-network';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || !url.pathname.startsWith('/plugins/')) return;
  if (url.pathname === NETWORK_PROBE) {
    event.respondWith(fetch(event.request));
    return;
  }
  event.respondWith(cacheFirst(event.request));
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}
