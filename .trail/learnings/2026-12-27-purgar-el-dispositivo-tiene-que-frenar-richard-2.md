---
title: "Purgar el dispositivo tiene que frenar y abortar las descargas en curso, sin quedarse esperando a una imagen colgada"
author: Richard
date: 2026-12-27
branch: main
cost: { minutes: 18, tokens: 1665716 }
id: l-b41e2a3c
scope: repo
status: active
replaces: l-510367e2
src: agent
touches:
  - GLOSSARY.md
  - docs/specs/offline-pwa.md
  - src/components/account-settings.tsx
  - src/components/chapter-selection.tsx
  - src/components/downloads-section.tsx
  - src/lib/download-queue.ts
  - src/lib/downloads.ts
  - src/lib/progress-queue.ts
  - tests/download-queue.spec.ts
  - tests/progress-offline.spec.ts
---

## Decided
- Borrar la cuenta purga lo mismo que cerrar sesión, y solo cuando el servidor confirma el borrado.
- Cada purga sube un contador para que lo pedido antes deje de escribir, aborta las peticiones de Páginas en curso y espera a la descarga actual antes de borrar.
## Tried and ruled out
- Solo vaciar las bases: la descarga en curso escribió 2 registros después.
- Esperar a la descarga en curso sin abortarla: una imagen que no responde dejaba colgado el cierre de sesión (reproducido con una prueba).
## Watch out
- Solo frena la pestaña que purga.
- Todo lanzador nuevo de descargas tiene que tomar el contador antes de su primera espera.
- Por lectura del código, sin reproducir: el service worker o la revalidación del lector aún podrían escribir durante la purga.

In the code: src/lib/downloads.ts (purgeEpoch, purgeDownloads, inFlight), src/lib/progress-queue.ts (purgeDevice), tests/download-queue.spec.ts.
