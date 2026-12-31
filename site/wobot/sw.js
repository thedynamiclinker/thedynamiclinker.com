// Cache only the companion's static shell. Never cache prompts, installers or account requests.
const version = 'wobot-companion-2';
const paths = [
  './', 'icon.svg', 'manifest.webmanifest', 'wobot.css', 'wobot.js', 'qr.js',
  '/assets/root-theme/theme.css?v=1', '/assets/root-theme/theme.js?v=1',
  '/assets/root-theme/dm-sans.woff2', '/assets/root-theme/appearance-han.woff2'
].map(path => new URL(path, self.location.href).href);
self.addEventListener('install', event => event.waitUntil(
  caches.open(version).then(cache => cache.addAll(paths)).then(() => self.skipWaiting())
));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('wobot-companion-') && k !== version)
    .map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !paths.includes(request.url)) return;
  event.respondWith(fetch(request).then(response => {
    if (response.ok && !response.redirected) {
      const copy = response.clone();
      caches.open(version).then(cache => cache.put(request, copy)).catch(() => {});
    }
    return response;
  }).catch(() => caches.open(version).then(cache => cache.match(request))));
});
