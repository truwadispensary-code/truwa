// Service worker: keeps the app on the phone so it opens with no signal,
// and sends saved entries in the background when signal returns.
var CACHE = 'truwa-v1.0.0';
var FILES = ['./', 'index.html', 'style.css', 'config.js', 'i18n.js', 'db.js', 'sync.js', 'app.js', 'app_patient.js', 'app_store.js', 'app_view.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'fonts/NotoNaskhArabic-arabic.woff2'];

importScripts('config.js', 'db.js', 'sync.js');

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // server calls go straight to the network
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(function (hit) {
    var net = fetch(e.request).then(function (r) {
      if (r && r.ok) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); }
      return r;
    }).catch(function () { return hit || caches.match('index.html'); });
    return hit || net;
  }));
});

self.addEventListener('sync', function (e) {
  if (e.tag === 'truwa-sync') e.waitUntil(flushOutbox());
});
