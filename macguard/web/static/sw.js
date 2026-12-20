/* Service worker MacGuard.
 *
 * Note : un service worker n'est enregistre que dans un contexte securise
 * (HTTPS ou localhost). Sur une adresse LAN en HTTP simple, l'enregistrement
 * echoue : l'application reste normalement utilisable (le manifeste suffit
 * pour l'installation en raccourci sur Android).
 */

const CACHE = "macguard-v7";
const SHELL = [
  "/",
  "/static/v2/app.css",
  "/static/v2/js/main.js",
  "/static/v2/js/core.js",
  "/static/v2/js/store.js",
  "/static/v2/js/views.js",
  "/static/icon-192.png",
  "/static/icon-512.png",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // L'API reste toujours reseau : elle porte l'etat vivant du routeur.
  if (url.pathname.startsWith("/api/")) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        return response;
      })
      .catch(() => caches.match(request).then((hit) => hit || caches.match("/")))
  );
});
