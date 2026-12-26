// Keeps a copy of the app on the phone, so that it opens without internet.
// Change the version number whenever any app file changes, or phones keep the old copy.
const cachePrefix = "shopping-checklist-";
const cacheName = `${cachePrefix}v1`;
const appFiles = [
  "./",
  "style.css",
  "store.js",
  "app.js",
  "vendor/html5-qrcode.min.js",
  "manifest.webmanifest",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(cacheName).then((cache) => cache.addAll(appFiles.map((file) => new Request(file, { cache: "reload" }))))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        // Other apps on the same github.io address have their own caches.
        Promise.all(names.filter((name) => name.startsWith(cachePrefix) && name !== cacheName).map((name) => caches.delete(name)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || !event.request.url.startsWith(self.registration.scope)) {
    return;
  }

  event.respondWith(
    caches
      .open(cacheName)
      .then((cache) => cache.match(event.request.mode === "navigate" ? "./" : event.request))
      .then((cached) => cached || fetch(event.request))
  );
});
