const CACHE_NAME = "smart-mess-shell-v5";
const FIREBASE_CDN = "https://www.gstatic.com/firebasejs/10.12.2/";
const EXTERNAL_RUNTIME_HOSTS = new Set([
  "www.gstatic.com",
  "cdn.jsdelivr.net",
  "cdnjs.cloudflare.com"
]);
const EXTERNAL_PRECACHE = [
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js",
  "https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css",
  "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css"
];
const SHELL = [
  "/",
  "/index.html",
  "/login.html",
  "/offline.html",
  "/dashboard.html",
  "/pages/meals/meals.html",
  "/pages/expenses/expenses.html",
  "/pages/bazar-duty/bazar-duty.html",
  "/pages/settings/backup.html",
  "/firebase/firebase-config.js",
  "/firebase/tenant-data.js",
  "/assets/js/meals.js",
  "/assets/js/expenses.js",
  "/assets/js/expense-helpers.mjs",
  "/assets/js/expense-category-helpers.mjs",
  "/assets/js/mess-config-helpers.mjs",
  "/assets/js/currency-display.js",
  "/assets/js/meal-helpers.mjs",
  "/assets/js/offline-queue.js",
  "/assets/js/bazar-duty.js",
  "/assets/js/notifications.js",
  "/assets/js/pwa-register.js",
  "/assets/css/style.css",
  "/assets/css/darkmode.css",
  "/assets/css/responsive.css",
  "/assets/images/logo.png"
];

async function cacheSuccessfulResponse(cache, request, response) {
  if (response && (response.ok || response.type === "opaque")) {
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Install only after the complete same-origin app shell is available.
    await cache.addAll(SHELL);
    // Best-effort warm-up for pinned third-party runtime modules/styles.
    // A CDN outage must not prevent the same-origin shell from installing.
    await Promise.all(EXTERNAL_PRECACHE.map(async url => {
      try {
        const request = new Request(url, { mode: "cors", credentials: "omit" });
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response);
      } catch (error) {
        console.warn("Optional offline dependency was not cached:", url, error);
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith("smart-mess-") && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;
  const approvedExternal = EXTERNAL_RUNTIME_HOSTS.has(url.hostname)
    && (
      (url.hostname === "www.gstatic.com" && url.href.startsWith(FIREBASE_CDN))
      || (url.hostname === "cdn.jsdelivr.net" && url.pathname.startsWith("/npm/bootstrap@5.3.3/"))
      || (url.hostname === "cdnjs.cloudflare.com" && url.pathname.startsWith("/ajax/libs/font-awesome/6.5.2/"))
    );

  // Cache the pinned third-party runtime only after it has been fetched online.
  // Never cache arbitrary cross-origin requests or user/account API responses.
  if (!sameOrigin && !approvedExternal) return;

  if (request.mode === "navigate" && sameOrigin) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok) await cacheSuccessfulResponse(cache, request, response);
        return response;
      } catch {
        return (await cache.match(request))
          || (await cache.match(new URL(request.url).pathname))
          || (await cache.match("/offline.html"))
          || Response.error();
      }
    })());
    return;
  }

  const isStaticAsset = sameOrigin
    ? ["style", "script", "image", "font"].includes(request.destination)
    : approvedExternal;

  if (!isStaticAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      return await cacheSuccessfulResponse(cache, request, response);
    } catch {
      return Response.error();
    }
  })());
});
