---
title: "El service worker no debe responder peticiones de otro origen: el re-fetch rompe el hotlink de imágenes"
author: Richard
date: 2026-12-08
branch: design/theme-uber
cost: { minutes: 5, tokens: 2528170 }
id: l-f0352b0e
scope: repo
status: active
replaces: l-920189ed
src: agent
touches:
  - src/app/sw.ts
  - tests/pwa-offline.spec.ts
  - src/app/~offline/page.tsx
  - package.json
---

## Decided
El SW de la PWA (#32) no responde NADA de otro origen. Se conservan solo las reglas de `defaultCache` cuyo matcher es función y rechaza un origen cruzado; las RegExp se descartan porque matchean por extensión sin mirar el origen.

Medido: `respondWith(fetch(request))` sobre un `<img>` no-cors de otro origen falla con `net::ERR_FAILED` y la petición nunca llega al servidor. Sin `respondWith` la misma imagen carga. Con el SW anterior se rompían las portadas y todas las Páginas del lector (hotlink directo, `image-pipeline.md`).

«Descargas» en «Sin conexión» apunta a `/biblioteca`: la sección llega con #34 y un ancla inexistente es un enlace roto. `esbuild` con versión exacta, como el stack de `docs/specs/v1.md`.

## Tried and ruled out
- **`NetworkOnly` para `!sameOrigin`**: parece «no cachear», pero SÍ llama `respondWith(fetch(request))`, que es lo que rompe el hotlink. Network-only ≠ dejar pasar.
- **Filtrar solo los matchers-función**: deja vivas las RegExp (`static-image-assets`, SWR para `.png/.webp`), que cachean portadas contra `image-pipeline.md` y rompen su carga.
- **CSP**: quitarla o ampliar `connect-src` antes del registro no cambia nada.
- **Playwright**: se reprodujo con Chromium crudo sin interceptación de red.
- **Private Network Access**: se reprodujo contra un origen público.
- **`new Request(url, { mode: 'no-cors' })`**: mismo fallo; no es el modo re-emitido.

## Watch out
- La suite bloquea los SW globalmente (`serviceWorkers: "block"`), así que ningún test detectaba esto. La regresión está en `tests/pwa-offline.spec.ts`, con el fixture de imágenes en otro puerto.
- Toda sonda de caché necesita un control del mismo origen que SÍ cargue y afirmar `naturalWidth > 0` antes de leer cachés: la primera sonda «pasó» con el `<img>` sin cargar.
- El filtro corre EN EL WORKER al arrancar: el array completo sigue en el bundle. Ver `cross-origin` en `sw.js` no prueba que la regla esté activa.
- Tocar `src/app/~offline/page.tsx` obliga a reconstruir: su revisión de precache sale del TSX.

In the code:
- `src/app/sw.ts`: `...defaultCache.filter(rule => typeof rule.matcher === "function" && !rule.matcher({ sameOrigin: false, url: new URL("https://example.invalid/probe.webp"), ... }))`, sin regla `!sameOrigin`. `typeof === "function"` ya excluye las RegExp: una guarda `instanceof RegExp` extra es redundante.
- El probe usa `example.invalid`, no el CDN real: acoplarlo a Olympus era frágil.
- `tests/pwa-offline.spec.ts`: 6 tests; el nuevo siembra Serie/Capítulo/Páginas con `startImageFixture()` y espera `naturalWidth > 0`.
- Verificado: typecheck limpio, `npm run build:test`, suite completa 190 passed.
