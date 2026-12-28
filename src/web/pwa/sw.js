/*
 * Service worker mínimo, de propósito: NÃO guarda o app nem dados do aluno. Só garante uma página "sem internet"
 * decente quando a navegação falha. Assim uma atualização nunca fica presa numa cópia velha e nada pessoal fica no aparelho.
 */
const CACHE = 'studium-offline-__VERSION__';
const FILES = ['/offline.html', '/icons/icon-192.png', '/fonts/fonts.css', '/fonts/inter-latin-wght-normal.woff2', '/fonts/space-grotesk-latin-wght-normal.woff2'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html')));
  else if (e.request.method === 'GET' && url.origin === self.location.origin && FILES.includes(url.pathname)) e.respondWith(fetch(e.request).catch(() => caches.match(url.pathname)));
});
