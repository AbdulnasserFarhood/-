// ميزان / Mezan: كاش للواجهة عشان تشتغل أوفلاين، والتحديث من الشبكة أول ما يتوفر
const CACHE = 'mezan-v6';
const SHELL = [
  './',
  './index.html',
  './style.css?v=5',
  './app.js?v=5',
  './sound.js?v=5',
  './voice.js?v=5',
  './logo.svg',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // الجدول (Apps Script) وخطوط Google ما بنخزّنهم
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(cache => cache.put(req, copy));
        return res;
      })
      .catch(() => caches.match(req).then(hit => hit || caches.match('./index.html')))
  );
});
