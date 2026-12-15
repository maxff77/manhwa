---
title: "Las Páginas del lector salen de nuestro dominio con caché de 30 días, no immutable, porque el id de una Página no cambia al re-sincronizar"
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 17, tokens: 2521661 }
id: l-f5a7395c
scope: repo
status: active
src: agent
touches:
  - src/lib/image-url.ts
  - "src/app/api/pages/[pageId]/route.ts"
  - tests/pages-proxy.spec.ts
  - "src/app/api/series/[slug]/chapters/[externalId]/pages/route.ts"
  - tests/api-chapter-pages.spec.ts
  - tests/reader.spec.ts
  - src/app/sw.ts
  - src/app/api/image-errors/route.ts
  - tests/api-image-errors.spec.ts
  - src/components/reader.tsx
---

## Decided
- #60: el lector pide las Páginas a /api/pages/<pageId> (pública, streaming desde la Fuente, sin guardar nada en el servidor). Reemplaza el hotlink de v1 para la lectura online; las Descargas siguen por /api/offline/pages/<pageId>, intactas.
- Cache-Control público con max-age de 30 días, SIN immutable. El navegador cachea; el servidor y el service worker no.
- La ruta pública lleva un tope de 15 s en el fetch al origen: sin sesión, una Fuente lenta dejaría conexiones abiertas.
- El beacon de errores de imagen ahora recibe la URL propia (relativa), así que la validación de /api/image-errors acepta rutas relativas.
- El service worker tiene una regla NetworkOnly para /api/pages/.

## Tried and ruled out
- immutable con un año de vida: el id de Página NO cambia cuando cambia la imagen. La sincronización hace upsert por (chapterId, position) y solo actualiza sourceUrl, así que una imagen cambiada se vería vieja hasta un año.
- Dejar el beacon como estaba: el test del lector mockea /api/image-errors y pasaba, pero la ruta real devolvía 400 por URL relativa y se perdía todo error.

## Watch out
- El default de Serwist trae una regla NetworkFirst para cualquier GET same-origin bajo /api/ (caché «apis», 16 entradas, espera de 10 s). Sin la regla NetworkOnly propia, el SW atraparía las Páginas. Verificado leyendo node_modules/@serwist/turbopack/dist/index.worker.mjs; no probado en navegador porque la suite bloquea service workers.
- tests/progress.spec.ts:566 (offset exacto al volver) es intermitente y falla también con sw.ts y el manifiesto en HEAD (3 de 6 y 2 de 8 repeticiones), así que no viene de #60.
- No correr npm run build:test mientras una suite sigue en marcha: reconstruye .next bajo el servidor vivo, deja el puerto 3100 ocupado y dos pruebas de push-sw fallaron por eso.
- docs/specs/image-pipeline.md sigue diciendo hotlink; la actualiza otro ticket del padre #59.

In the code: src/app/api/pages/[pageId]/route.ts, src/lib/image-url.ts (pageUrl, coverUrl), src/app/sw.ts, src/app/api/image-errors/route.ts, tests/pages-proxy.spec.ts.
