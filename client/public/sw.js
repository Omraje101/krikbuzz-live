// The service worker: a small program the browser keeps, even when the page is closed. It stands between the page and
// the network, so the app can open without internet. It only ever keeps the page itself (HTML, script, styles, icons).
// The scorecard is saved by the page (client/src/device.js). Logins, chat, predictions and Ask are never kept here.
const CACHE = 'app-v1';
const SLOW_MS = 4000; // a phone can be "connected" and still get no answer

self.addEventListener('install', (event) => {
  event.waitUntil(fetch('/', { cache: 'no-store' }).then(savePage).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
    await self.clients.claim(); // work for the page that is already open, too
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin || pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') event.respondWith(page(event));
  else if (pathname.startsWith('/assets/')) event.respondWith(asset(request));
  // Everything else is left alone: the browser handles it as if this file did not exist. WebSockets never come here.
});

/** The HTML: network first, so a new version is used as soon as it is live. The saved one is only for no or slow internet. */
async function page(event) {
  const network = fetch(event.request);
  event.waitUntil(network.then((res) => savePage(res.clone())).catch(() => {})); // goes on after a slow answer, too
  const saved = await caches.match('/');
  if (!saved) return network;
  const tooSlow = new Promise((resolve) => setTimeout(resolve, SLOW_MS, saved));
  try {
    const res = await Promise.race([network, tooSlow]);
    return res.ok ? res : saved; // for example an error page while the server restarts
  } catch {
    return saved;
  }
}

/** Scripts and styles have a hash of their content in the name. The same name is always the same file, so a copy is never old. */
async function asset(request) {
  return (await caches.match(request.url)) ?? fetch(request);
}

/**
 * Saves a page together with every file it names. The files go in first and the HTML last. If one of them fails, the old
 * page with its old files stays, so what is saved always fits together.
 */
async function savePage(res) {
  if (!res.ok) throw new Error(`page: HTTP ${res.status}`);
  const html = await res.clone().text();
  const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((match) => match[1]);
  const cache = await caches.open(CACHE);
  for (const file of files) {
    if (!file.startsWith('/assets/') || !(await cache.match(file))) await cache.add(file); // add() fails unless the answer is OK
  }
  await cache.put('/', res);
  for (const { url } of await cache.keys()) {
    const { pathname } = new URL(url);
    if (pathname !== '/' && !files.includes(pathname)) await cache.delete(url); // left over from the version before
  }
}
