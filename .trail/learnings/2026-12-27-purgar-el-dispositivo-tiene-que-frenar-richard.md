---
title: "Purgar el dispositivo tiene que frenar también las descargas que ya van en curso, o vuelven a escribir lo borrado"
author: Richard
date: 2026-12-27
branch: main
cost: { minutes: 11, tokens: 1568907 }
id: l-510367e2
scope: repo
status: active
src: agent
touches:
  - src/lib/downloads.ts
  - src/lib/progress-queue.ts
  - src/lib/download-queue.ts
  - src/components/chapter-selection.tsx
  - src/components/downloads-section.tsx
  - tests/download-queue.spec.ts
---

## Decided
- Borrar la cuenta purga lo mismo que cerrar sesión, y solo cuando el servidor confirma el borrado.
- Cada purga sube un contador; quien pidió una descarga antes deja de escribir, y la purga espera a la que está en curso antes de borrar.
## Tried and ruled out
- Solo vaciar las bases al borrar la cuenta: la prueba encontró 2 registros escritos después por la descarga en curso.
## Watch out
- Solo frena la pestaña que purga; otra pestaña descargando puede seguir escribiendo.
- Todo lanzador nuevo de descargas tiene que mirar el contador tras cada espera previa a descargar.

In the code: src/lib/downloads.ts (purgeEpoch, purgeDownloads), src/lib/progress-queue.ts (purgeDevice), src/lib/download-queue.ts, src/components/chapter-selection.tsx, src/components/downloads-section.tsx, tests/download-queue.spec.ts.
