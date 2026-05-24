const CACHE = 'ground-v3';

const STATIC = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,600;1,300&family=DM+Sans:opsz,wght@9..40,300;9..40,400;9..40,500&display=swap',
  'https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.min.js'
];

// ── Install: pre-cache static assets ─────────────────────────────────────────
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => {
      console.log('[SW] Pre-caching static assets');
      return Promise.allSettled(STATIC.map(url => c.add(url).catch(err => console.warn('[SW] cache miss:', url, err))));
    }).then(() => self.skipWaiting())
  );
});

// ── Activate: delete old caches ───────────────────────────────────────────────
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => { console.log('[SW] Deleting old cache:', k); return caches.delete(k); }))
    ).then(() => self.clients.claim())
  );
});

// ── Fetch: network-first for API, cache-first for everything else ─────────────
self.addEventListener('fetch', e => {
  const { request } = e;
  const url = new URL(request.url);

  // API: network-first, fall back to cache
  if (url.pathname.startsWith('/api/')) {
    e.respondWith(
      fetch(request)
        .then(res => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then(c => c.put(request, clone));
          }
          return res;
        })
        .catch(() => caches.match(request).then(c => c || new Response(
          JSON.stringify({ error: 'Offline' }), { status: 503, headers: { 'Content-Type': 'application/json' } }
        )))
    );
    return;
  }

  // Static: cache-first, fall back to network
  e.respondWith(
    caches.match(request).then(cached => {
      if (cached) { console.log('[SW] Cache hit:', url.pathname); return cached; }
      return fetch(request).then(res => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(request, clone));
        }
        return res;
      });
    })
  );
});
