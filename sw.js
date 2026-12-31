'use strict';

// Offline-Start: App-Dateien liegen im Cache und werden im Hintergrund aktualisiert.
// Bei jeder Änderung hochzählen, gleich wie unten in den Einstellungen (index.html): kleine Änderung 2.5, großer Sprung 3.0.
// Der Browser vergleicht nur, ob sich diese Datei geändert hat, die Höhe der Zahl spielt keine Rolle.
const SHELL = 'abos-app-2.5';
const ASSETS = 'abos-logos-v3';
const FILES = ['./', 'style.css', 'config.js', 'excel.js', 'app.js', 'farbe-logo.js', 'mail.js', 'push.js', 'abgleich.js', 'dropbox.js', 'daten.js', 'start.js', 'mail-skript.txt', 'fonts/schibsted-grotesk.woff2', 'data/marken.json', 'manifest.webmanifest', 'icons/app-180.png', 'icons/app-192.png', 'icons/app-512.png', 'icons/app-512-maskable.png', 'icons/logo.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('abos-') && n !== SHELL && n !== ASSETS).map((n) => caches.delete(n)));
    await self.clients.claim();
    // Bis Version 4 blieb nach einem Update die alte Seite stehen. Neuere Seiten laden sich selbst neu (app.js).
    if (names.some((n) => /^abos-app-v[1-4]$/.test(n))) {
      const pages = await self.clients.matchAll({ type: 'window' });
      await Promise.all(pages.map((c) => c.navigate(c.url).catch(() => {})));
    }
  })());
});

const cacheFirst = async (request) => {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === location.origin && url.pathname.includes('/logos/')) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (url.origin !== location.origin) return;
  // Die Landing Page gehört nicht zur App: sonst stünde sie im Cache an Stelle der Startseite.
  if (url.pathname.startsWith(new URL('about/', self.registration.scope).pathname)) return;
  const key = request.mode === 'navigate' ? './' : request;
  const update = (async () => {
    // Bei Seitenaufrufen ohne Anhängsel wie ?code=, das Dropbox bei der Anmeldung mitgibt
    const res = await fetch(request.mode === 'navigate' ? './' : request, { cache: 'no-cache' });
    if (res.ok) await (await caches.open(SHELL)).put(key, res.clone());
    return res;
  })();
  event.waitUntil(update.catch(() => {}));
  event.respondWith((async () => (await (await caches.open(SHELL)).match(key)) || update)());
});
