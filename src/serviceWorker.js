/*
 * Lets the app be installed and start from the device. It keeps the app only (page, code, icons,
 * cities), never the imagery: the app exists to show fresh images, and EUMETSAT's requests go
 * through as if this file did not exist.
 *
 * The build replaces the two placeholders below (vite.config.ts) and writes the result to
 * dist/sw.js. Any change to a kept file changes VERSION, so each deployment installs its own cache.
 *
 * No skipWaiting: a new version takes over once every tab of the old one is closed, so a page
 * never loses the files it was built with.
 */
const VERSION = '__VERSION__';
const FILES = ['__FILES__'];

// The prefix matters: every project of the same github.io account shares one cache storage.
const PREFIX = 'mtg-rgb-hd-app-';
const CACHE = PREFIX + VERSION;
const PAGE = self.registration.scope;
const KEPT = new Set(FILES.map((file) => new URL(file, PAGE).href));
const PAGE_TIMEOUT_MS = 3000;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => (
    // Past the browser's own cache, which may still hold the previous deployment's page.
    cache.addAll([...KEPT].map((url) => new Request(url, { cache: 'no-cache' })))
  )));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(
    names.filter((name) => name.startsWith(PREFIX) && name !== CACHE).map((name) => caches.delete(name)),
  )));
});

/** The page comes from the network, so a deployment shows at once; the kept one is for no or slow network. */
async function answerPage(request) {
  const kept = await caches.open(CACHE).then((cache) => cache.match(PAGE, { ignoreVary: true }));
  if (!kept) return fetch(request);
  const network = fetch(request).then((response) => (response.ok ? response : kept), () => kept);
  const timeout = new Promise((resolve) => { setTimeout(() => resolve(kept), PAGE_TIMEOUT_MS); });
  return Promise.race([network, timeout]);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Without the query: a share link (`?view=`) is the same page.
  const address = url.origin + url.pathname;
  if (address === PAGE && request.mode === 'navigate') {
    event.respondWith(answerPage(request));
  } else if (address !== PAGE && KEPT.has(address)) {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match(address, { ignoreVary: true })).then((kept) => kept ?? fetch(request)));
  }
});
