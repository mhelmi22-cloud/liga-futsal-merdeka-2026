const CACHE_PREFIX = "mypa-pwa-";
const CACHE_NAME = CACHE_PREFIX + "v1";
const SCOPE = new URL(self.registration.scope);

const PRECACHE = [
  "./",
  "./index.html",
  "./styles.css?v=20270102-9",
  "./app.js?v=20270102-9",
  "./data.json",
  "./manifest.webmanifest",
  "./assets/hero-golf.jpg",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/icon-maskable-512.png",
  "./assets/apple-touch-icon.png",
  "./assets/favicon-32.png"
];

function canonical(url) {
  const clean = new URL(url, SCOPE);
  clean.search = "";
  clean.hash = "";
  if (clean.pathname === SCOPE.pathname || clean.pathname === SCOPE.pathname + "index.html") {
    clean.pathname = SCOPE.pathname;
  }
  return clean.href;
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(PRECACHE.map(async (path) => {
      const url = new URL(path, SCOPE).href;
      const response = await fetch(url, { cache: "no-cache" });
      if (!response.ok) throw new Error("Gagal simpan " + path);
      await cache.put(canonical(url), response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("range")) return;

  const url = new URL(request.url);
  // Jangan pintas API luaran seperti Open-Meteo atau halaman di luar skop MyPA.
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE.pathname)) return;

  const path = url.pathname.slice(SCOPE.pathname.length);
  const isNavigation = request.mode === "navigate";
  if (isNavigation && path !== "" && path !== "index.html") return;

  const supported = /\.(?:html|css|js|json|webmanifest|png|jpg|jpeg|svg|webp|ico|woff2?)$/i.test(path);
  if (!isNavigation && path !== "" && !supported) return;
  if (path === "sw.js") return;

  const key = canonical(url.href);
  let cacheWrite = Promise.resolve();

  const network = (async () => {
    try {
      // Sentiasa dapatkan versi terkini; semak semula HTTP cache pelayar.
      const response = await fetch(request.url, {
        cache: "no-cache",
        credentials: "same-origin",
        redirect: "follow"
      });
      if (response.ok && response.status === 200 && response.type === "basic") {
        const copy = response.clone();
        cacheWrite = caches.open(CACHE_NAME)
          .then((cache) => cache.put(key, copy))
          .catch(() => {});
      }
      if (!response.ok && response.status >= 500) {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(key);
        if (cached) return cached;
      }
      return response;
    } catch (error) {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(key);
      if (cached) return cached;
      throw error;
    }
  })();

  event.waitUntil(network.then(() => cacheWrite).catch(() => {}));
  event.respondWith(network);
});
