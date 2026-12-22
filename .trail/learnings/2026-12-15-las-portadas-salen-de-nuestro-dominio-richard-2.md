---
title: Las portadas salen de nuestro dominio por un proxy de streaming y la URL propia se calcula al responder
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 6, tokens: 873461 }
id: l-8cbf14ea
scope: repo
status: active
replaces: l-abd5d783
src: agent
touches:
  - next.config.ts
  - package.json
  - playwright.config.ts
  - src/app/(auth)/layout.tsx
  - "src/app/api/covers/[slug]/route.ts"
  - "src/app/api/pages/[pageId]/route.ts"
  - src/app/api/series/route.ts
  - src/app/biblioteca/page.tsx
  - "src/app/compartida/[shareId]/page.tsx"
  - src/app/page.tsx
---

## Decided
- #61: las portadas se piden a /api/covers/<slug>, con el mismo streaming y la misma cache de 30 dias sin immutable que las Paginas. Las dos rutas comparten un solo helper de streaming. Las URLs de origen (coverSourceUrl) siguen en la base; la URL propia se calcula al responder.
- La CSP de img-src queda solo con 'self', data: y blob:. TEST_IMAGE_ORIGIN se quito de next.config.ts, playwright.config.ts y del script build:test.
- og:image usa URL absoluta armada con BETTER_AUTH_URL, con respaldo a http://localhost:3000 si falta (marcado con ponytail:).
- Colecciones: el SQL del mazo devuelve el slug de cada Serie con portada y la URL propia se arma en JS, porque antes agregaba URLs sin slug.
- El service worker tiene NetworkOnly para /api/covers/ y /api/pages/: sin ella, la regla NetworkFirst por defecto de Serwist para GET same-origin bajo /api/ atraparia las portadas.

## Tried and ruled out
- Cambiar el esquema o reescribir URLs persistidas: fuera de alcance del padre #59.

## Watch out
- La regla NetworkOnly del SW no se probo en navegador: la suite bloquea service workers. Solo se verifico leyendo la config de Serwist.
- Si BETTER_AUTH_URL falta en produccion, og:image apunta a localhost sin avisar.
- La ruta de portadas no filtra deletedAt: la portada de una Serie retirada sigue publica por slug.
- Una coverSourceUrl vacia ("") se trata distinto en el SQL de Colecciones (solo NULL) que en coverOf (falsy): daria un <img> roto. Ingest usa ?? null, asi que es improbable.
- La suite corre sobre el build: tras tocar rutas o la CSP hay que reconstruir con npm run build:test.
- docs/specs/image-pipeline.md sigue diciendo hotlink; lo actualiza otro ticket del padre #59.

In the code: src/lib/image-url.ts (coverUrl, coverOf, ownCovers, coverAbsoluteUrl, streamImage), src/app/api/covers/[slug]/route.ts, src/app/sw.ts, src/lib/collections.ts, next.config.ts, tests/covers-proxy.spec.ts, tests/image-csp.spec.ts.
