/* Verkko ensin, välimuisti varalle: sisältötiedostojen muutokset näkyvät heti, ja sovellus toimii myös ilman verkkoa. */
const CACHE = 'kielikoulu-v1';
const SHELL = ['./', 'index.html', 'css/style.css', 'js/core.js', 'js/app.js', 'manifest.webmanifest',
  'content/languages.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(e.request))
  );
});
