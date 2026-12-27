/// <reference lib="webworker" />
import { defaultCache } from "@serwist/turbopack/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { CacheFirst, NetworkOnly, Serwist, StaleWhileRevalidate } from "serwist";
import type { AlertPayload as JobAlertPayload } from "@/ingest/alerts";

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

// Una sola lectura: el build sustituye `self.__SW_MANIFEST` por la lista entera.
// En `next dev` llega vacía (#83).
const precacheEntries = self.__SW_MANIFEST;

const serwist = new Serwist({
  precacheEntries,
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
    // Sin lista, pedir el shell lanza `non-precached-url` al evaluar el script y
    // el worker no arranca: sin él no hay push.
    navigateFallback: precacheEntries?.length ? "/~reader" : undefined,
    navigateFallbackAllowlist: [/^\/series\/[^/]+\/capitulo\/[^/]+/],
  },
  runtimeCaching: [
    // Páginas descargadas (#34): cache-first incluso online, clave por pageId.
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/api/offline/pages/"),
      handler: new CacheFirst({ cacheName: "offline-pages" }),
    },
    // Páginas del lector (#60) y portadas (#61): el default de Serwist las atraparía
    // con su regla NetworkFirst de `/api/` (caché «apis», 16 entradas, espera de 10 s).
    // Solo red: la caché larga es la del navegador, no la del SW.
    {
      matcher: ({ url, sameOrigin }) =>
        sameOrigin && (url.pathname.startsWith("/api/pages/") || url.pathname.startsWith("/api/covers/")),
      handler: new NetworkOnly(),
    },
    // Auth: solo con red. La caché «apis» del default devolvía una sesión ya revocada,
    // que reescribía su caducidad y hacía purgar Descargas que debían conservarse.
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/api/auth/"),
      handler: new NetworkOnly(),
    },
    // Hilos (#70): solo con red. La caché «apis» del default serviría Comentarios
    // viejos, o los de otra sesión del mismo dispositivo.
    {
      matcher: ({ url, sameOrigin }) =>
        sameOrigin &&
        url.pathname.startsWith("/api/") &&
        (url.pathname.endsWith("/comments") ||
          url.pathname.endsWith("/reactions") ||
          url.pathname.startsWith("/api/comments/") ||
          url.pathname.startsWith("/api/notifications")),
      handler: new NetworkOnly(),
    },
    // Catálogo y Búsqueda: solo con red, sin fallback (offline-pwa.md).
    {
      matcher: ({ url, sameOrigin, request }) =>
        sameOrigin && (url.pathname === "/" || url.pathname === "/catalogo") && isDocument(request, url, sameOrigin),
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
    // El SW NO responde nada de otro origen: ni una regla propia ni las del
    // default de Serwist. Medido (#32): cuando el worker hace
    // respondWith(fetch(request)) sobre un <img> no-cors de otro origen, el
    // re-fetch falla con net::ERR_FAILED y la petición nunca sale — se rompían
    // las portadas y las Páginas del lector (entonces hotlink directo). Desde #59 las imágenes salen de nuestro origen y las sirven las reglas NetworkOnly de arriba; esta regla sigue valiendo para cualquier otro origen.
    // Sin respondWith el navegador hace la petición original y cargan.
    // Por eso se descartan también las reglas RegExp del default (imágenes,
    // fuentes de Google, catch-all): matchean por extensión sin mirar el origen.
    ...defaultCache.filter(
      (rule) =>
        typeof rule.matcher === "function" &&
        !rule.matcher({
          sameOrigin: false,
          url: new URL("https://example.invalid/probe.webp"),
          request: new Request("https://example.invalid/probe.webp"),
          event: undefined as never,
        }),
    ),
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

// Un miss de caché con la red caída hace que CacheFirst lance
// SerwistError("no-response"); sin catch handler esa promesa rechazada llega a
// respondWith y el <img> recibe net::ERR_FAILED sin traza. Un 504 deja al lector
// su placeholder normal («No se pudo cargar la Página» + Reintentar).
// RuntimeCaching no admite catchHandler por regla (medido: tsc TS2353); el
// handler global de Serwist es la única vía, así que se acota por pathname.
serwist.setCatchHandler(async ({ url }) => {
  if (url.pathname.startsWith("/api/offline/pages/")) {
    return new Response(null, { status: 504, statusText: "Página no descargada y sin conexión" });
  }
  return Response.error();
});

serwist.addEventListeners();

/**
 * Payload de la Alerta que envía el poller (#33, alerts.md §Envío del aviso).
 * El tipo vive en el job: dos declaraciones se desincronizaban al añadir un
 * campo. `import type` se borra al compilar, así que el SW no arrastra código
 * de servidor.
 */
type AlertPayload = JobAlertPayload & { icon?: string };

self.addEventListener("push", (event) => {
  let payload: AlertPayload;
  try {
    payload = event.data?.json() as AlertPayload;
  } catch {
    // Sin payload legible no hay nada que mostrar: el Capítulo sigue en la Serie.
    return;
  }
  if (!payload?.title || !payload?.url) return;
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      // El tag por Serie reemplaza la alerta anterior en el dispositivo.
      tag: payload.tag,
      icon: payload.icon ?? "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data as { url?: string } | null)?.url;
  if (!url) return;
  const target = new URL(url, self.location.origin).href;
  event.waitUntil(
    (async () => {
      // Una pestaña de la app ya abierta se enfoca y navega; si no, se abre.
      const clientList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clientList) {
        if (new URL(client.url).origin !== self.location.origin || !("navigate" in client)) continue;
        // Navegar primero: `focus()` rechaza con «Not allowed to focus a
        // window» cuando el gesto no viene de una Alerta real del SO
        // (medido con CDP), y ese rechazo abortaba la navegación entera.
        await client.navigate(target);
        // ponytail: best-effort; si el navegador no deja enfocar, la pestaña
        // ya quedó en el Capítulo.
        await client.focus().catch(() => {});
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});
