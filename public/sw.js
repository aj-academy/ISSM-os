/* global caches */
/**
 * ISSM College OS service worker.
 * Network-only by default. Cache only the public offline shell and approved static files.
 * Never cache authenticated documents, API, auth, Supabase, or sensitive records.
 */
const CACHE_PREFIX = "issm-pwa-";
const CACHE_VERSION = "issm-pwa-v1";

const PRECACHE_PATHS = [
  "/offline",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-512-maskable.png",
  "/issm-logo.png",
  "/manifest.webmanifest",
];

const DOWNLOAD_EXTENSION = /\.(pdf|zip|docx?|xlsx?|pptx?|csv)$/i;

function absoluteUrl(path) {
  return new URL(path, self.location.origin).href;
}

function isSensitiveUrl(url) {
  const host = url.hostname.toLowerCase();
  if (host === "supabase.co" || host.endsWith(".supabase.co") || host.endsWith(".supabase.in")) {
    return true;
  }
  if (url.origin !== self.location.origin) return true;
  const path = url.pathname.toLowerCase();
  if (path === "/api" || path.startsWith("/api/")) return true;
  if (path === "/auth" || path.startsWith("/auth/")) return true;
  return false;
}

function isApprovedPublicPath(pathname) {
  if (PRECACHE_PATHS.indexOf(pathname) !== -1) return true;
  return pathname.startsWith("/icons/");
}

function isRuntimeCacheablePath(pathname) {
  if (pathname === "/offline") return false;
  return isApprovedPublicPath(pathname);
}

function isDownloadPath(pathname) {
  const path = pathname.toLowerCase();
  return DOWNLOAD_EXTENSION.test(path) || path === "/documents" || path.startsWith("/documents/");
}

function hasApprovedPrecacheType(path, response) {
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (path === "/offline") return contentType.indexOf("text/html") !== -1;
  if (path.endsWith(".png")) return contentType.indexOf("image/png") !== -1;
  if (path === "/manifest.webmanifest") {
    return contentType.indexOf("json") !== -1 || contentType.indexOf("manifest") !== -1;
  }
  return false;
}

function canStore(request, response) {
  if (!request || request.method !== "GET") return false;
  if (!response || !response.ok) return false;
  if (
    response.type === "opaque" ||
    response.type === "opaqueredirect" ||
    response.type === "error" ||
    response.type === "cors"
  ) {
    return false;
  }
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return false;
  }
  if (isSensitiveUrl(url) || isDownloadPath(url.pathname)) return false;
  if (!isApprovedPublicPath(url.pathname)) return false;
  if (!isRuntimeCacheablePath(url.pathname)) return false;
  if (request.mode === "navigate" || request.destination === "document") return false;
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (contentType.indexOf("text/html") !== -1) return false;
  const cacheControl = response.headers.get("cache-control") || "";
  if (/no-store|private/i.test(cacheControl)) return false;
  if (response.headers.has("set-cookie")) return false;
  return true;
}

async function precachePublicShell() {
  const cache = await caches.open(CACHE_VERSION);
  await Promise.all(
    PRECACHE_PATHS.map(async (path) => {
      const request = new Request(absoluteUrl(path), { credentials: "omit", cache: "reload" });
      const response = await fetch(request);
      if (request.mode === "navigate") {
        throw new Error("Precache request must not be a navigation");
      }
      if (!response || !response.ok || !hasApprovedPrecacheType(path, response)) {
        throw new Error("Refusing to precache " + path);
      }
      if (
        response.type === "opaque" ||
        response.type === "opaqueredirect" ||
        response.type === "error" ||
        response.type === "cors"
      ) {
        throw new Error("Refusing to precache " + path);
      }
      if (response.headers.has("set-cookie")) {
        throw new Error("Refusing to precache a Set-Cookie response");
      }
      await cache.put(request, response.clone());
    }),
  );
}

function offlineFallbackResponse() {
  const html =
    "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>Offline · ISSM College OS</title>" +
    "<body style=\"font-family:sans-serif;padding:24px\"><h1>You are offline</h1>" +
    "<p>ISSM College OS cannot reach the network. This notice does not contain private records.</p>" +
    "<p><a href=\"/\">Try again</a></p></body></html>";
  return new Response(html, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function navigateNetworkOnly(request) {
  try {
    return await fetch(request);
  } catch {
    const cache = await caches.open(CACHE_VERSION);
    const offline = await cache.match(absoluteUrl("/offline"), { ignoreSearch: true });
    if (offline) return offline;
    return offlineFallbackResponse();
  }
}

async function networkFirstStatic(request) {
  const cache = await caches.open(CACHE_VERSION);
  try {
    const response = await fetch(request);
    if (canStore(request, response)) {
      try {
        await cache.put(request, response.clone());
      } catch {
        // Quota failures must not block the public asset response.
      }
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw new TypeError("Failed to fetch");
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(precachePublicShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          if (key.startsWith(CACHE_PREFIX) && key !== CACHE_VERSION) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        }),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "SKIP_WAITING") return;
  self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (isSensitiveUrl(url) || isDownloadPath(url.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(navigateNetworkOnly(request));
    return;
  }

  if (!isRuntimeCacheablePath(url.pathname)) return;
  event.respondWith(networkFirstStatic(request));
});
