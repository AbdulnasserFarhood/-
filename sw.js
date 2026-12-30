// ميزان / Mezan: كاش للواجهة عشان تشتغل أوفلاين، والتحديث من الشبكة أول ما يتوفر
// عند تغيير أي ملف في SHELL، ارفع رقم النسخة هون
const CACHE = 'mezan-v10';

const SHELL = [
  './',
  './index.html',
  './style.css?v=8',
  './app.js?v=8',
  './sound.js?v=7',
  './voice.js?v=7',
  './logo.svg',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // كل ملف لحاله: ملف ناقص ما يوقف تثبيت الباقي
    await Promise.all(SHELL.map(url =>
      cache.add(url).catch(err => console.warn('SW: ما قدرت أخزن', url, err))
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // الجدول (Apps Script) وخطوط Google ما بنخزّنهم
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    try {
      // الشبكة أولاً، وإذا نجحت نحدّث الكاش
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        event.waitUntil(caches.open(CACHE).then(c => c.put(req, copy)));
      }
      return res;
    } catch (err) {
      const hit = await caches.match(req);
      if (hit) return hit;
      // الصفحة الرئيسية بس تنرجع HTML، الـJS والـCSS ما نرجع لهم HTML بالغلط
      if (req.mode === 'navigate') {
        const shell = await caches.match('./index.html');
        if (shell) return shell;
      }
      return Response.error();
    }
  })());
});
