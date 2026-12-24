---
title: La publicidad horizontal al inicio de un Capítulo se oculta sin borrarla y el Progreso sigue guardando la posición original
author: Richard
date: 2026-12-24
branch: main
cost: { minutes: 15, tokens: 1379439 }
id: l-62bd906b
scope: repo
status: active
src: agent
touches:
  - src/ingest/pages.ts
  - src/components/reader.tsx
  - src/app/page.tsx
---

## Decided
#85: la imagen más ancha que alta en las dos primeras posiciones se marca como oculta y no se entrega. El Progreso (local y servidor) sigue guardando la posición original, no el índice en la lista visible, para que lo ya guardado lleve a la misma imagen. El lector traduce entre posición e índice, y la portada cuenta solo las visibles.

In the code: `Page.hidden`, `visiblePages` y `syncChapterPages` en `src/ingest/pages.ts`; `positionOf`/`indexOf` en `src/components/reader.tsx`; la consulta de «Continúa leyendo» en `src/app/page.tsx`.

## Tried and ruled out
Renumerar las posiciones al ocultar: la identidad de una Página es (capítulo, posición) y movería el Progreso ya guardado.

## Watch out
Cualquier consulta nueva que cuente o liste Páginas para el Usuario debe excluir las ocultas, y la posición ya no coincide con el índice. Una Descarga hecha antes de ocultar pasa a desactualizada al abrirse con red y se sigue leyendo entera.
