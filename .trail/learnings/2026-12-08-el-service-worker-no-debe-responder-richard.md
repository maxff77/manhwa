---
title: "El service worker no debe responder peticiones de otro origen: el re-fetch rompe el hotlink de imágenes"
author: Richard
date: 2026-12-08
branch: design/theme-uber
cost: { minutes: 1, tokens: 0 }
id: l-920189ed
scope: repo
status: active
replaces: l-5fd09f7c
src: agent
touches:
  - src/app/sw.ts
  - tests/pwa-offline.spec.ts
  - src/app/~offline/page.tsx
  - package.json
---

## Decided
El service worker de la PWA (#32) NO responde ninguna petición de otro origen: ni una regla propia ni las del `defaultCache` de Serwist. Se filtran las reglas cuyo matcher es función y rechaza un origen cruzado, y se descartan TODAS las RegExp (imágenes, fuentes de Google, catch-all), porque matchean por extensión sin mirar el origen.

Medido con sondas sobre el build de producción: cuando el worker hace `respondWith(fetch(request))` sobre un `<img>` no-cors de otro origen, el re-fetch falla con `net::ERR_FAILED` y la petición NUNCA llega al servidor destino. Sin `respondWith` (passthrough), la misma imagen carga. Con el SW como estaba se rompían las portadas y todas las Páginas del lector (hotlink directo, `image-pipeline.md`).

La causa NO es la CSP (se probó quitándola y ampliando `connect-src` antes del registro), NO es Playwright (se reprodujo con Chromium crudo sin interceptación de red), NO es Private Network Access (se reprodujo contra un origen público). Es el re-fetch del worker sobre una petición no-cors de origen cruzado.

El acceso «Descargas» de la página «Sin conexión» apunta a `/biblioteca`, no a `/biblioteca#descargas`: la sección no existe hasta #34 y un ancla a una sección inexistente es un enlace roto hoy. Al llegar #34 se restaura el ancla.

`esbuild` va con versión exacta (`0.28.2`), como el resto del stack fijado en `docs/specs/v1.md`.

## Tried and ruled out
- **Regla `NetworkOnly` para `!sameOrigin`** (lo que había): parece «no cachear», pero `NetworkOnly` SÍ llama `respondWith(fetch(request))`, y eso es justo lo que rompe el hotlink. Network-only para origen cruzado no equivale a dejarlo pasar.
- **Filtrar solo los matchers-función**: deja vivas las RegExp del default (`static-image-assets` con StaleWhileRevalidate para `.png/.webp`), que cachean portadas de Olympus contra `image-pipeline.md` y además rompen su carga.
- **Ampliar `connect-src` o quitar la CSP del documento**: no cambia el resultado; el fallo no es de CSP.
- **Reconstruir la petición con `new Request(url, { mode: 'no-cors' })`**: mismo fallo. No es el modo de la petición re-emitida.
- **Culpar al arnés**: la primera sonda dio «sin entradas de otro origen en Cache Storage» y parecía un pase, pero el `<img>` nunca había cargado (`naturalWidth: 0`). Toda sonda de caché necesita un control del mismo origen que SÍ cargue y afirmar `naturalWidth > 0` antes de leer cachés.

## Watch out
- La suite bloquea los SW globalmente (`serviceWorkers: "block"` en `playwright.config.ts`), así que NINGÚN test existente detectaba este fallo. La regresión vive en `tests/pwa-offline.spec.ts` («el lector carga Páginas de otro origen con el service worker activo»), con el fixture de imágenes en otro puerto.
- El filtro de `defaultCache` se evalúa EN EL WORKER al arrancar, no en build: el array completo sigue en el bundle servido. Ver el texto `cross-origin` en `sw.js` no prueba que la regla esté activa.
- Cambiar `src/app/~offline/page.tsx` obliga a reconstruir: su revisión de precache sale del TSX (`shellRevision`).
- El probe sintético del filtro usa `https://example.invalid/probe.webp`, no un dominio real de Olympus: acoplar el filtro al CDN era frágil.

In the code:
- `src/app/sw.ts`: `...defaultCache.filter(rule => typeof rule.matcher === "function" && !(rule.matcher instanceof RegExp) && !rule.matcher({ sameOrigin: false, ... }))`, sin regla `!sameOrigin`.
- `tests/pwa-offline.spec.ts`: 6 tests; el nuevo siembra Serie/Capítulo/Páginas con `startImageFixture()` y espera `naturalWidth > 0`.
- `src/app/~offline/page.tsx`: ambos accesos con `href="/biblioteca"`; el comentario marca qué restaurar en #34.
- Verificado: `npm run typecheck` limpio; `npm run build:test` + `npx playwright test tests/pwa-offline.spec.ts tests/reader.spec.ts` → 11 passed.
