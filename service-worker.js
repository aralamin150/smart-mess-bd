const CACHE_NAME = "smart-mess-shell-v1";
const SHELL = [
  "/",
  "/index.html",
  "/login.html",
  "/offline.html",
  "/dashboard.html",
  "/pages/meals/meals.html",
  "/pages/expenses/expenses.html",
  "/pages/bazar-duty/bazar-duty.html",
  "/firebase/firebase-config.js",
  "/firebase/tenant-data.js",
  "/assets/js/meals.js",
  "/assets/js/expenses.js",
  "/assets/js/expense-helpers.mjs",
  "/assets/js/meal-helpers.mjs",
  "/assets/js/offline-queue.js",
  "/assets/js/bazar-duty.js",
  "/assets/js/notifications.js",
  "/assets/css/style.css",
  "/assets/css/darkmode.css",
  "/assets/css/responsive.css",
  "/assets/js/pwa-register.js",
  "/assets/images/logo.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("smart-mess-") && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(request, response.clone());
        }
        return response;
      } catch {
        return (await caches.match(request))
          || (await caches.match("/offline.html"))
          || Response.error();
      }
    })());
    return;
  }

  if (["style", "script", "image", "font"].includes(request.destination)) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(request, response.clone());
        }
        return response;
      } catch {
        return Response.error();
      }
    })());
  }
});
