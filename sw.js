// Nombre del caché de la aplicación (incrementar en cada cambio estructural de caché)
const CACHE_NAME = 'planetbrands-v3';

// Archivos estáticos y librerías que se guardan en el teléfono para modo offline
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json',
  './logo.png',
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'
];

// Instalación: precarga recursos críticos sin bloquear si un CDN externo falla temporalmente
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        ASSETS_TO_CACHE.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => null)
        )
      );
    })
  );
});

// Activación: limpia cachés antiguos y toma control cuando la página lo autoriza
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return null;
        })
      )
    ).then(() => self.clients.claim())
  );
});

// Control explícito desde la aplicación para no interrumpir operaciones en curso
self.addEventListener('message', (event) => {
  const data = event && event.data ? event.data : {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'CLEAR_HTML_CACHE') {
    event.waitUntil(
      caches.open(CACHE_NAME).then(async (cache) => {
        const keys = await cache.keys();
        await Promise.all(
          keys
            .filter((req) => {
              const u = req.url || '';
              return u.endsWith('/') || u.includes('index.html');
            })
            .map((req) => cache.delete(req))
        );
      })
    );
  }
});

// Intercepción de solicitudes:
// - Supabase, comprobaciones de versión y métodos no-GET: SIEMPRE red directa sin caché.
// - Navegación / index.html: Network-First (red primero con no-cache) y respaldo offline en caché.
// - Recursos estáticos (logo, manifest, librerías): Stale-While-Revalidate.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (!req || req.method !== 'GET') {
    return;
  }

  const url = req.url || '';

  // Nunca cachear llamadas a Supabase ni sondeos de versión (?pb_vcheck=)
  if (url.includes('supabase.co') || url.includes('pb_vcheck=')) {
    return;
  }

  const acceptHeader = req.headers.get('accept') || '';
  const isNavigationOrHtml =
    req.mode === 'navigate' ||
    acceptHeader.includes('text/html') ||
    url.endsWith('/index.html') ||
    url.endsWith('/planet-brands/') ||
    url.endsWith('/planet-brands');

  if (isNavigationOrHtml) {
    e.respondWith(
      fetch(new Request(req.url, { cache: 'no-cache', credentials: req.credentials }))
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put('./index.html', responseToCache.clone()).catch(() => {});
              cache.put(req, responseToCache).catch(() => {});
            });
          }
          return networkResponse;
        })
        .catch(async () => {
          const exactMatch = await caches.match(req);
          if (exactMatch) return exactMatch;
          const indexMatch = await caches.match('./index.html');
          if (indexMatch) return indexMatch;
          return caches.match('./');
        })
    );
    return;
  }

  // Activos estáticos: devolver rápido desde caché y actualizar en segundo plano
  e.respondWith(
    caches.match(req).then((cachedResponse) => {
      const fetchPromise = fetch(req)
        .then((networkResponse) => {
          if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(req, responseToCache).catch(() => {});
            });
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});
