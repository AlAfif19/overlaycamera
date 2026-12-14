// Service worker: precache every static asset, serve cache-first (works offline).
// Bump VERSION on every release so clients pick up the new files.

const VERSION = '1.2.0';
const CACHE = `photo-tracer-${VERSION}`;

// Keep in sync with the files in the repo (tests/sw.test.mjs checks this).
const ASSETS = [
  './',
  'index.html',
  'privacy.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/main.js',
  'js/autoshot.js',
  'js/camera.js',
  'js/capture.js',
  'js/geometry.js',
  'js/i18n.js',
  'js/overlay.js',
  'js/platform.js',
  'js/pwa.js',
  'js/sketch.js',
  'js/sound.js',
  'js/storage.js',
  'js/vision.js',
  'js/vision-worker.js',
  'js/wakelock.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // cache: 'reload' bypasses the HTTP cache so we never precache stale files.
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))),
  );
  // No skipWaiting() here: the page shows "Versi baru tersedia" and asks first.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key.startsWith('photo-tracer-') && key !== CACHE).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
      if (cached) return cached;
      try {
        return await fetch(request);
      } catch (err) {
        // Offline and not cached: fall back to the app shell for page loads.
        if (request.mode === 'navigate') {
          const shell = await cache.match('index.html');
          if (shell) return shell;
        }
        throw err;
      }
    })(),
  );
});
