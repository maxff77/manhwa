/// <reference lib="webworker" />
import { defaultCache } from "@serwist/turbopack/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { CacheFirst, NetworkOnly, Serwist, StaleWhileRevalidate } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

/** Rutas de documento (HTML o RSC), no assets. */
function isDocument(request: Request, url: URL, sameOrigin: boolean) {
  if (!sameOrigin || url.pathname.startsWith("/api/")) return false;
  return request.mode === "navigate" || request.headers.get("RSC") === "1";
}

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  // Shell del lector (v1.md): la ruta del Capítulo es un shell cliente, así que
  // una navegación a cualquier /series/<slug>/capitulo/<id> se sirve con el HTML
  // prerenderizado de /~reader y el cliente pide el manifiesto. Sin esto, un
  // Capítulo no visitado con red no existe offline (la ruta dinámica no emite
  // HTML en el build: fallback null).
  precacheOptions: {
    cleanupOutdatedCaches: true,
    navigateFallback: "/~reader",
    navigateFallbackAllowlist: [/^\/series\/[^/]+\/capitulo\/[^/]+/],
  },
  runtimeCaching: [
    // Páginas descargadas (#34): cache-first incluso online, clave por pageId.
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/api/offline/pages/"),
      handler: new CacheFirst({ cacheName: "offline-pages" }),
    },
    // Catálogo y Búsqueda: solo con red, sin fallback (offline-pwa.md).
    {
      matcher: ({ url, sameOrigin, request }) =>
        sameOrigin && url.pathname === "/" && isDocument(request, url, sameOrigin),
      handler: new NetworkOnly(),
    },
    // Serie y Biblioteca: stale-while-revalidate.
    {
      matcher: ({ url, sameOrigin, request }) =>
        sameOrigin &&
        (url.pathname.startsWith("/series/") || url.pathname.startsWith("/biblioteca")) &&
        isDocument(request, url, sameOrigin),
      handler: new StaleWhileRevalidate({ cacheName: "series-biblioteca" }),
    },
    // ponytail: el default de Serwist trae dos reglas de origen cruzado (fuentes
    // de Google y un NetworkFirst «cross-origin» que cachearía las portadas de
    // Olympus). v1 no cachea imágenes (image-pipeline.md: hotlink directo) y la
    // tipografía es Geist vía next/font, mismo origen. Se conservan solo las
    // reglas cuyo matcher rechaza un origen cruzado; el resto, network-only.
    ...defaultCache.filter(
      (rule) =>
        typeof rule.matcher !== "function" ||
        !rule.matcher({
          sameOrigin: false,
          url: new URL("https://media.imagesolymp.xyz/cover.webp"),
          request: new Request("https://media.imagesolymp.xyz/cover.webp"),
          event: undefined as never,
        }),
    ),
    {
      matcher: ({ sameOrigin }) => !sameOrigin,
      handler: new NetworkOnly(),
    },
  ],
  fallbacks: {
    entries: [
      {
        url: "/~offline",
        matcher: ({ request }) => request.destination === "document",
      },
    ],
  },
});

serwist.addEventListeners();
