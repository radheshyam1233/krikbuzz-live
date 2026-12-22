const cacheName = "krikbuzz-shell-v2";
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
      const fonts = [];
      for (const css of assets.filter((x) => x.endsWith(".css"))) {
        const body = await (await fetch(css)).text();
        for (const m of body.matchAll(/url\(["']?(\/assets\/[^)"']+\.woff2)/g))
          fonts.push(m[1]);
      }
      await cache.addAll([
        ...new Set([...assets, ...fonts]),
        "/stadium.png",
        "/icon.svg",
        "/manifest.webmanifest",
      ]);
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

self.addEventListener("push", (event) => {
  if (!event.data) return;
  const { title, body, seq } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icon.svg",
      tag: "wicket-" + seq,
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window" });
      const tab = tabs.find((c) => new URL(c.url).pathname === "/");
      return tab ? tab.focus() : self.clients.openWindow("/");
    })(),
  );
});
