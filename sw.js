'use strict';

// Offline-Start: App-Dateien liegen im Cache und werden im Hintergrund aktualisiert.
const SHELL = 'abos-app-v11';
const ASSETS = 'abos-logos-v1';
const FILES = ['./', 'style.css', 'excel.js', 'app.js', 'mail-skript.txt', 'data/marken.json', 'manifest.webmanifest', 'icons/app-180.png', 'icons/app-192.png', 'icons/app-512.png', 'icons/app-512-maskable.png', 'icons/logo.svg'];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400;500;700;800&display=swap';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
    // Die Schrift ist kein Muss: ohne sie nimmt die App die Systemschrift.
    try {
      const assets = await caches.open(ASSETS);
      const css = await fetch(FONT_CSS);
      if (css.ok) {
        await assets.put(FONT_CSS, css.clone());
        const urls = (await css.text()).match(/https:\/\/fonts\.gstatic\.com\/[^)'"]+/g) || [];
        await Promise.all([...new Set(urls)].map((u) => assets.add(u)));
      }
    } catch { /* später erneut über fetch */ }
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
  const font = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (font || (url.origin === location.origin && url.pathname.includes('/logos/'))) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (url.origin !== location.origin) return;
  // Die Landing Page gehört nicht zur App: sonst stünde sie im Cache an Stelle der Startseite.
  if (url.pathname.startsWith(new URL('about/', self.registration.scope).pathname)) return;
  const key = request.mode === 'navigate' ? './' : request;
  const update = (async () => {
    const res = await fetch(request, request.mode === 'navigate' ? {} : { cache: 'no-cache' });
    if (res.ok) await (await caches.open(SHELL)).put(key, res.clone());
    return res;
  })();
  event.waitUntil(update.catch(() => {}));
  event.respondWith((async () => (await (await caches.open(SHELL)).match(key)) || update)());
});
