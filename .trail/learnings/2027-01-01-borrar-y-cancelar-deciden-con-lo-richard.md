---
title: Borrar y cancelar deciden con lo guardado en el momento y alcanzan también lo que aún no tiene registro
author: Richard
date: 2027-01-01
branch: worktree-agent-a48fdc2858fceda55
cost: { minutes: 22, tokens: 1414489 }
id: l-e4aef677
scope: repo
status: active
src: agent
touches:
  - GLOSSARY.md
  - src/components/chapter-selection.tsx
  - src/components/downloads-section.tsx
  - src/components/queue-notice.tsx
  - src/lib/motion.ts
  - tests/download-review.spec.ts
  - src/components/reader.tsx
  - src/lib/download-queue.ts
  - src/lib/downloads.ts
  - tests/downloads-shelf.spec.ts
---

## Decided
- Borrar todo de una Serie sube un contador por Serie, y la Precarga compara contadores tomados antes de su primera petición, porque un Capítulo que aún no tenía registro no se podía cortar por su id y volvía a descargarse (reproducido con una prueba).
- Cancelar algo en curso corta primero y solo borra si lo guardado no es legible, porque la fila en pantalla podía ir por detrás y borraba una copia recién completada sin confirmar (reproducido reteniendo la relectura).
- In the code: `stopSeries` y `deletionGuard` en `src/lib/downloads.ts`, `discardDownload` en `src/lib/download-queue.ts`, pruebas en `tests/download-review.spec.ts`.
