---
title: Las portadas salen de nuestro dominio por un proxy de streaming y la URL propia se calcula al responder
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 15, tokens: 1777545 }
id: l-abd5d783
scope: repo
status: active
src: agent
touches:
  - src/lib/image-url.ts
  - "src/app/api/pages/[pageId]/route.ts"
  - "src/app/api/covers/[slug]/route.ts"
  - src/app/page.tsx
  - src/app/biblioteca/page.tsx
  - src/lib/collections.ts
  - src/app/(auth)/layout.tsx
  - src/app/api/series/route.ts
  - "src/app/series/[slug]/page.tsx"
  - "src/app/compartida/[shareId]/page.tsx"
---

## Decided
- #61: las portadas se piden a /api/covers/<slug>, con el mismo streaming y la misma cache de 30 dias sin immutable que las Paginas. Las dos rutas comparten un solo helper de streaming. Las URLs de origen (coverSourceUrl) siguen en la base; la URL propia se calcula al responder.
- La CSP de img-src queda solo con 'self', data: y blob:. TEST_IMAGE_ORIGIN se quito de next.config.ts, playwright.config.ts y del script build:test.
- og:image usa URL absoluta armada con BETTER_AUTH_URL (con respaldo a http://localhost:3000 si falta).
- Colecciones: el SQL del mazo ahora devuelve el slug de cada Serie con portada y la URL propia se arma en JS, porque antes agregaba URLs sin slug.

## Tried and ruled out
- Cambiar el esquema o reescribir URLs persistidas: fuera de alcance del padre #59.

## Watch out
- Al guardar esta nota el trabajo estaba sin commitear y las revisiones de Standards y Spec seguian en curso.
- No se agrego regla NetworkOnly para /api/covers/ en el service worker, solo existe la de /api/pages/. La regla NetworkFirst por defecto de Serwist para GET bajo /api/ podria atrapar las portadas. No verificado: revisar.
- La suite corre sobre el build: tras tocar rutas o la CSP hay que reconstruir con npm run build:test.
- docs/specs/image-pipeline.md sigue diciendo hotlink; lo actualiza otro ticket del padre.

In the code: src/lib/image-url.ts (coverUrl, coverOf, ownCovers, coverAbsoluteUrl, streamImage), src/app/api/covers/[slug]/route.ts, src/lib/collections.ts, next.config.ts, tests/covers-proxy.spec.ts, tests/image-csp.spec.ts.
