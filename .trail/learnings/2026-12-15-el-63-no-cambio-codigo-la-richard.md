---
title: "El #63 no cambio codigo: la CSP y su test ya venian de #60 y #61, solo se alinearon las specs con el proxy de streaming"
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 8, tokens: 1290643 }
id: l-db88e050
scope: repo
status: active
src: agent
touches:
  - docs/specs/image-pipeline.md
  - PRODUCT.md
  - docs/specs/offline-pwa.md
  - docs/specs/collections.md
  - docs/specs/v1.md
  - tests/support/images.ts
  - next.config.ts
  - tests/image-csp.spec.ts
  - docs/agents/issue-tracker.md
---

## Decided
En #63 la CSP sin hosts de Olympus y su test ya estaban hechos por #60 y #61. El trabajo real fue docs: reescribir la spec del pipeline de imagenes (lectura online y portadas por proxy de streaming, sin hotlink) y quitar de PRODUCT.md, v1.md, offline-pwa.md y collections.md las menciones de hotlink e IMAGE_MODE, que no existe en el codigo. No se retiro el origen de pruebas de imagenes porque 11 specs lo siguen usando.

## Tried and ruled out
Borrar tests/support/images.ts: el ticket lo pedia solo si ya nada lo usaba, y todos los specs del lector y de Descargas lo importan.

## Watch out
La captura de consola de Reticle empieza al conectar el SDK: no prueba que no hubo bloqueos de CSP en el primer render; solo que /api/pages y /api/covers respondieron 200. La spec v1.md aun nombra la caché R2 como fallback no construido.

In the code: next.config.ts (img-src), tests/image-csp.spec.ts, tests/support/images.ts, docs/specs/image-pipeline.md, src/app/api/pages/[pageId]/route.ts, src/app/api/covers/[slug]/route.ts.
