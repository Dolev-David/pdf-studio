/* PDF Studio service worker: keeps the app available offline and updates it in the background. */
const VERSION = '1.12.0-20261228170908';
const CACHE = 'pdfprivate-' + VERSION;
const FILES = ['./index.html', './manifest.webmanifest', './icons/icon-48.png', './icons/icon-192.png', './icons/icon-512.png', './privacy.html', './licenses.html'];
// the OCR engine is downloaded on first use; its folder is named by its content, so it is kept across app updates
const OCR_CACHE = 'pdfprivate-ocr';


self.addEventListener('install', e => {
  // bypass the browser's HTTP cache: a new version must not be filled with the previous version's files
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('pdfprivate-') && k !== CACHE && k !== OCR_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  // the app only reads files. Anything that sends is stopped here and never reaches the network: a phone where an earlier
  // version was installed may go on offering "share to PDF Studio" for a while, and would send the file to the web server
  if (req.method !== 'GET') return e.respondWith(req.mode === 'navigate' ? Response.redirect('./', 303) : Response.error());
  if (new URL(req.url).origin !== location.origin) return;
  if (/\/ocr\/[0-9a-f]+\//.test(new URL(req.url).pathname)) return e.respondWith((async () => {
    const oc = await caches.open(OCR_CACHE);
    const hit = await oc.match(req, { ignoreSearch: true }); if (hit) return hit;
    const res = await fetch(req);
    if (res.ok) e.waitUntil((async () => {   // stored in the background, so the page sees the download progress
      await oc.put(req, res.clone());
      // older engine versions are no longer needed
      const dir = new URL(req.url).pathname.replace(/[^/]+$/, '');
      for (const k of await oc.keys()) if (!new URL(k.url).pathname.startsWith(dir)) oc.delete(k);
    })());
    return res;
  })());
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // pages we keep (privacy, licenses) open as themselves; any other address of the app opens the app
    const hit = await cache.match(req, { ignoreSearch: true })
      || (req.mode === 'navigate' && new URL(req.url).pathname.match(/\/(index\.html)?$/) ? await cache.match('./index.html') : null);
    if (hit) return hit;
    try {
      const res = await fetch(req);
      // only the app's own files: other sites on the same address (other GitHub Pages of the account) are not kept
      if (res.ok && req.mode !== 'navigate' && req.url.startsWith(self.registration.scope)) cache.put(req, res.clone());
      return res;
    } catch (err) {
      return (req.mode === 'navigate' && await cache.match('./index.html')) || Response.error();
    }
  })());
});

