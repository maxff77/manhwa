---
title: El Hilo de comentarios nace con visibilidad solo de primer nivel y el id de la Serie viaja en la ruta de slug
author: Richard
date: 2026-12-16
branch: design/theme-uber
cost: { minutes: 15, tokens: 4652805 }
id: l-18e0fd8f
scope: repo
status: active
src: agent
touches:
  - "src/app/api/chapters/[chapterId]/comments/route.ts"
  - "src/app/api/series/[slug]/comments/route.ts"
  - "src/app/series/[slug]/page.tsx"
  - src/app/sw.ts
  - src/components/comment-thread.tsx
  - src/components/reader.tsx
  - src/lib/comments.ts
  - tests/comments.spec.ts
  - docs/agents/issue-tracker.md
  - docs/specs/comments.md
---

## Decided
- #70 entrega solo Comentarios de primer nivel. La regla de visibilidad efectiva (ancestro oculto) queda para #73, cuando existan las Respuestas; hoy la pieza compartida solo mira el estado del propio Comentario.
- Con el orden Mejores, un Comentario recién publicado recarga la lista en vez de ponerse el primero, porque nace con 0 Reacciones.
- Los Hilos no pasan por el service worker: regla NetworkOnly para cualquier ruta /api/.../comments, para que la caché «apis» por defecto no sirva Comentarios viejos ni de otra sesión.

## Tried and ruled out
- Nombrar el segmento de la ruta de la Serie `[seriesId]`: Next exige el mismo nombre que las rutas hermanas bajo /api/series/, así que el id de la Serie viaja en `[slug]`.

## Watch out
- El test del lector con Hilo necesita al menos una Página persistida y el vínculo con la Fuente: sin ellas el manifiesto responde 502 y el lector muestra el error en vez del Hilo.
- El lector marca el extremo de la barra con el final de `main`, no del documento, porque debajo ahora va el Hilo. Esto no tiene test propio.
- La regla del service worker para los Hilos no tiene test: la suite bloquea los service workers.
- Pendiente de #70: el permalink `#comentario-<id>` probablemente no hace scroll, porque los Comentarios cargan tras la página (inferido, sin probar).

In the code: src/lib/comments.ts (visibleWhere, listThread, createComment), src/components/comment-thread.tsx, src/app/sw.ts, src/components/reader.tsx, tests/comments.spec.ts.
