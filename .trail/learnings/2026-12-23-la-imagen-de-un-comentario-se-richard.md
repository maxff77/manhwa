---
title: La imagen de un Comentario se sirve sin caché y se guarda en disco solo en desarrollo y pruebas
author: Richard
date: 2026-12-23
branch: main
cost: { minutes: 12, tokens: 2018507 }
id: l-15efbe7e
scope: repo
status: active
src: agent
touches:
  - tests/comment-images.spec.ts
  - src/lib/comment-images.ts
  - src/lib/comments.ts
---

## Decided
La imagen se sirve por una ruta propia con la misma visibilidad que el Comentario y sin caché, porque una copia guardada seguiría viéndose después de ocultarlo. En desarrollo y pruebas se guarda en disco; en producción, en R2. El cupo diario cuenta también las imágenes de Comentarios eliminados, para que borrar no devuelva cupo.
In the code: COMMENT_IMAGES_DIR activa el disco y en producción no se define. src/lib/comment-images.ts, serveImage en src/lib/comments.ts, imageBytes se conserva al vaciar imageKey.

## Tried and ruled out

## Watch out
El camino de R2 no se ha probado contra un bucket real. Quedan archivos huérfanos si falla el borrado o si una Serie o un Capítulo se borran en cascada; no hay barrido.
