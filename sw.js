const CACHE_NAME = "regenradar-shell-v35";
const VENDOR_CACHE = "regenradar-vendor-v1";
const ACTIVE_CACHES = [CACHE_NAME, VENDOR_CACHE];
const SHELL_FILES = [
  "./",
  "./index.html",
  "./app.css?v=radar-cache-v1",
  "./forecast-model.js?v=20260913-hourly-v2",
  "./app.js?v=radar-cache-v2",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/weather/bewoelkt.svg",
  "./icons/weather/gewitter.svg",
  "./icons/weather/klar_nacht.svg",
  "./icons/weather/klar_tag.svg",
  "./icons/weather/nebel.svg",
  "./icons/weather/regen.svg",
  "./icons/weather/teils_bewoelkt_nacht.svg",
  "./icons/weather/teils_bewoelkt_tag.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_FILES)));
  self.skipWaiting();
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => !ACTIVE_CACHES.includes(key))
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== "GET") {
    return;
  }

  // Dynamische Wetterdaten niemals dauerhaft im SW cachen, damit sie frisch bleiben.
  if (url.origin === self.location.origin && url.pathname.startsWith("/radar/")) return;
  if (request.url.includes("maps.dwd.de/geoserver/wms") || request.url.includes("api.brightsky.dev/weather")) {
    return;
  }
  if (url.hostname === "tile.openstreetmap.org") {
    // Use the browser HTTP cache so OSM expiry and revalidation headers are honoured.
    return;
  }

  if (url.hostname === "unpkg.com") {
    event.respondWith(cacheFirst(request, VENDOR_CACHE));
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, CACHE_NAME, "./index.html"));
    return;
  }

  if (isSameOrigin) {
    event.respondWith(networkFirst(request, CACHE_NAME));
    return;
  }

  event.respondWith(cacheFirst(request, CACHE_NAME));
});

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);

  try {
    const response = await fetch(request);

    if (response && response.ok) {
      cache.put(request, response.clone());
    }

    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }

    if (fallbackUrl) {
      const fallback = await cache.match(fallbackUrl);
      if (fallback) {
        return fallback;
      }
    }

    throw error;
  }
}

async function cacheFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  if (cached) {
    return cached;
  }

  try {
    const response = await fetch(request);

    if (response && (response.ok || response.type === "opaque")) {
      cache.put(request, response.clone());
    }

    return response;
  } catch (error) {
    if (fallbackUrl) {
      const fallback = await cache.match(fallbackUrl);
      if (fallback) {
        return fallback;
      }
    }

    throw error;
  }
}
