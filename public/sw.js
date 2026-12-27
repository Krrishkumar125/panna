// Only versioned public interface files belong here. Never cache reader data or API calls.
const PREFIX = "panna-reader-";
const CACHE = PREFIX + "panna-shell-revision";
const files = new Set([
  "/", "/app.js", "/audio.js", "/pcm.js", "/shelf.js", "/classics.js", "/sample.js",
  "/chapters.js", "/practice.js", "/line-reader.js", "/checks.js", "/styles.css", "/desk.css", "/practice.css",
  "/mark.svg", "/river.svg", "/panna.webmanifest"
]);

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(cache =>
    cache.addAll([...files].map(path => new Request(path, { cache: "reload" })))));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    const old = (await caches.keys()).filter(k => k.startsWith(PREFIX) && k !== CACHE);
    await Promise.all(old.map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || !files.has(url.pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(url.pathname) || fetch(req);
  })());
});
