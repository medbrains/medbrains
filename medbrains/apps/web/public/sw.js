/**
 * MedBrains Hospital OS Service Worker — PWA installability + offline app shell.
 *
 * Security / DPDP / NABH rule: NEVER caches `/api/*` responses or non-GET requests.
 * Only static app shell assets (`/assets/*`, `/icons/*`, `/index.html`, manifest) are cached.
 */
const SHELL_CACHE = "medbrains-shell-v1";
const SHELL_URLS = ["/index.html", "/manifest.webmanifest", "/favicon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((resp) => {
          if (resp.ok) {
            const copy = resp.clone();
            void caches.open(SHELL_CACHE).then((c) => c.put("/index.html", copy));
          }
          return resp;
        })
        .catch(() => caches.match("/index.html")),
    );
    return;
  }

  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/logo/")
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((resp) => {
            if (resp.ok) {
              const copy = resp.clone();
              void caches.open(SHELL_CACHE).then((c) => c.put(request, copy));
            }
            return resp;
          }),
      ),
    );
  }
});
