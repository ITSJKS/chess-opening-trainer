/* Two jobs. It adds the two headers that let Stockfish use every processor core, which GitHub Pages
   cannot send itself. And it always asks for the newest files, so an update never mixes with old ones. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const q = e.request, url = new URL(q.url);
  if (q.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(q.url, {cache: 'no-cache', credentials: 'same-origin'}).then(r => {
    if (!r.ok) return r;
    const h = new Headers(r.headers);
    h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response(r.body, {status: r.status, statusText: r.statusText, headers: h});
  }));
});
