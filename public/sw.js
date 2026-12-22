const cacheName = "krikbuzz-shell-v1";
self.addEventListener("install", (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      const html = await fetch("/", { cache: "reload" });
      const assets = [
        ...(await html.clone().text()).matchAll(
          /(?:src|href)="(\/assets\/[^"]+)"/g,
        ),
      ].map((m) => m[1]);
      await cache.addAll([...assets, "/icon.svg", "/manifest.webmanifest"]);
      await cache.put("/", html);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (
    url.origin !== location.origin ||
    url.pathname.startsWith("/api/") ||
    e.request.method !== "GET"
  )
    return;
  e.respondWith(
    fetch(e.request)
      .then(async (r) => {
        if (r.ok) {
          const cache = await caches.open(cacheName);
          await cache.put(e.request, r.clone());
        }
        return r;
      })
      .catch(() => caches.match(e.request)),
  );
});
