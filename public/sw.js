const CACHE_PREFIX = "ahp-rewards-shell-";
const BUILD = (new URL(self.location.href).searchParams.get("v") || "local").replace(/[^A-Za-z0-9]/g, "").slice(0, 40) || "local";
const CACHE_NAME = `${CACHE_PREFIX}${BUILD}`;
const SHELL_ASSETS = [
  "/ahp-logo.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon.png",
];
const SHELL_URLS = ["/offline", ...SHELL_ASSETS];

function anonymousRequest(url) {
  return new Request(url, { credentials: "omit", cache: "reload" });
}

function isStaticAsset(url) {
  return url.origin === self.location.origin && url.pathname.startsWith("/_next/static/");
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const assets = new Set();
    for (const path of SHELL_URLS) {
      // Never persist a personalized page during service worker installation.
      const request = anonymousRequest(new URL(path, self.location.origin));
      const response = await fetch(request);
      if (!response.ok) throw new Error("Offline shell could not be cached.");
      if (response.headers.get("content-type")?.includes("text/html")) {
        const html = await response.clone().text();
        for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
          const url = new URL(match[1].replaceAll("&amp;", "&"), self.location.origin);
          if (isStaticAsset(url)) assets.add(url.href);
        }
      }
      await cache.put(request, response);
    }
    // Include the shell's immutable CSS, scripts and preloaded fonts for styled offline use.
    for (const asset of assets) {
      const request = anonymousRequest(asset);
      const response = await fetch(request);
      if (!response.ok) throw new Error("Offline shell assets could not be cached.");
      if (response.headers.get("content-type")?.includes("text/css")) {
        const css = await response.clone().text();
        for (const match of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
          const url = new URL(match[1].trim(), asset);
          if (isStaticAsset(url)) assets.add(url.href);
        }
      }
      await cache.put(request, response);
    }
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      url.pathname === "/join" || url.pathname === "/account" ||
      url.pathname === "/auth" || url.pathname.startsWith("/auth/") ||
      url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    // Runtime navigations may contain member data: use the network without caching them.
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match("/offline")) || Response.error();
    }));
  } else if (isStaticAsset(url) || SHELL_ASSETS.includes(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })());
  }
});
