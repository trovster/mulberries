// Offline support: pages come from the network first (so deploys show up at
// once) and fall back to the cache; everything else is served from the cache
// and refreshed in the background.
// ponytail: one ever-growing cache; bump CACHE to clear old hashed assets if it gets large.
const CACHE = "v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (
    request.method !== "GET" ||
    new URL(request.url).origin !== location.origin
  )
    return;
  const network = fetch(request).then(async (response) => {
    if (response.status === 200) {
      const cache = await caches.open(CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  });
  event.waitUntil(network.catch(() => {}));
  event.respondWith(
    request.mode === "navigate"
      ? network.catch(() =>
          caches
            .match(request, { ignoreSearch: true })
            .then((hit) => hit || caches.match("/"))
            .then((hit) => hit || Response.error()),
        )
      : caches.match(request).then((hit) => hit || network),
  );
});
