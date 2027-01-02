self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const legacyCaches = new Set(["mypa-pwa-v1", "mypa-pwa-v2", "mypa-pwa-v3"]);
    if (self.caches) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => legacyCaches.has(key)).map((key) => caches.delete(key)));
    }
    await self.registration.unregister();
  })());
});
