// Lets Squaroku open without a connection, including from the Home Screen. It always tries the network
// first, so updates show straight away, and falls back to the last saved copy when offline.
// Other sites (Google Analytics, Firebase sign-in and sync) are left alone.
const CACHE = "squaroku-v1";
const CORE = ["./", "game.js", "puzzle.js", "style.css", "cloud.js", "cloud-merge.js", "firebase-config.js",
  "vendor/firebase.js", "favicon.svg", "fonts/figtree.woff2", "manifest.webmanifest", "icons/icon-192.png",
  "about.html", "privacy-policy.html"];

// Saved copies ignore ?v= cache-busters so the newest copy of each file replaces the last.
const keyFor = (url) => new URL(url).origin + new URL(url).pathname;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => Promise.all(CORE.map(async (file) => {
      const url = new URL(file, self.registration.scope).href;
      const response = await fetch(url, { cache: "no-cache" });
      if (response.ok) await cache.put(keyFor(url), response);
    })))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  const key = keyFor(request.url);
  event.respondWith(fetch(request).then((response) => {
    if (response.ok && response.type === "basic" && !response.redirected) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, copy)));
    }
    return response;
  }).catch(async () => {
    const saved = await caches.match(key);
    if (saved) return saved;
    if (request.mode === "navigate") return (await caches.match(keyFor(self.registration.scope))) || Response.error();
    return Response.error();
  }));
});
