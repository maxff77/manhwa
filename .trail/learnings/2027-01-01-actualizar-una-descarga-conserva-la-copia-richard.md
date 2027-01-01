---
title: Actualizar una Descarga conserva la copia anterior hasta tener entera la nueva
author: Richard
date: 2027-01-01
branch: worktree-agent-a7887e723d15f4349
cost: { minutes: 13, tokens: 692482 }
id: l-ac3de2a3
scope: repo
status: active
src: agent
touches:
  - src/components/chapter-selection.tsx
  - src/components/downloads-section.tsx
  - src/lib/download-queue.ts
  - src/lib/downloads.ts
  - tests/download-delete.spec.ts
  - tests/download-states.spec.ts
  - tests/support/carreras.ts
  - tests/support/descargar.ts
  - DESIGN.md
  - docs/specs/offline-pwa.md
---

## Decided
- #111: al volver a bajar un Capítulo con copia legible (listo o desactualizado), el registro sigue siendo la copia y lo nuevo va aparte en `incoming`. Antes se reescribía como descargando, y Cancelar borraba la copia sin confirmar (reproducido con una prueba).
- Cancelar pide confirmación solo si hay Páginas guardadas que perder: una manual interrumpida, o retomada sobre Páginas ya guardadas (`resumed`).
- «Interrumpido» no se guarda como estado: se deduce de un registro sin terminar que no está ni en la Cola ni bajando en esta pestaña, porque al cerrar la app nadie llega a escribirlo.

In the code: `downloadNow` y `deleteDownload` en src/lib/downloads.ts, `cancelDownload` en src/lib/download-queue.ts, src/components/downloads-section.tsx.
