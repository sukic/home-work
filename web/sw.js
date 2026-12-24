// Service worker: aplikace se načte i bez internetu.
// Strategie „nejdřív síť, pak cache“ – po nahrání nové verze na hosting se změny projeví hned.
// Data z Google (API) se tu necachují – ta si appka drží sama v localStorage.
const VERSION = 'v1.0.0';
const CACHE = 'domaci-prace-' + VERSION;
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/config.js',
  './js/app.js',
  './js/api.js',
  './js/store.js',
  './js/ui.js',
  './js/data.js',
  './js/views/login.js',
  './js/views/profiles.js',
  './js/views/pin.js',
  './js/views/kid.js',
  './js/views/parent.js',
  './js/views/members.js',
  './js/views/approve.js',
  './js/views/week.js',
  './js/views/chores.js',
  './js/views/dashboard.js',
  './icons/icon-192.png',
  './icons/favicon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('domaci-prace-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))
      )
  );
});
