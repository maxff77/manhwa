---
title: "Las Respuestas anidadas (#73) se piden por rama y quedan tres huecos conocidos: lápidas encadenadas, rama de un padre oculto y Respuesta nueva con más sin carg…"
author: Richard
date: 2026-12-19
branch: design/theme-uber
cost: { minutes: 55, tokens: 3567967 }
id: l-a6e62d39
scope: repo
status: active
src: agent
touches:
  - "src/app/api/comments/[commentId]/replies/route.ts"
  - src/components/comment-thread.tsx
  - src/lib/comments.ts
  - tests/comments.spec.ts
  - "src/app/api/comments/[commentId]/route.ts"
  - "src/app/api/series/[slug]/comments/route.ts"
  - src/app/sw.ts
---

## Decided
- #73 sirve las Respuestas por padre (`/api/comments/[commentId]/replies`), 10 por defecto y máximo 50, de más vieja a más nueva. La huella del cursor es `replies:<parentId>`: el padre ya implica el Hilo y las ramas no tienen orden.
- Una rama se abre solo si ningún ancestro está oculto para quien consulta (`branchOpen`, una consulta por nivel). Un ancestro eliminado no cierra la rama.
- La sangría se corta en el nivel 4 en escritorio y en el 3 bajo 640 px; «Continuar este hilo» abre ese Comentario como raíz nueva y reinicia el nivel.
- Una Respuesta recién publicada solo se añade en local si ya están cargadas todas las anteriores; si no, llega con «Ver N Respuestas». Añadirla siempre la dejaba antes que Respuestas más viejas y rompía el orden ascendente.

## Tried and ruled out
- Verificar con Reticle: el servidor MCP no conectó en la sesión, así que el criterio de #73 no se cumplió; solo hay cobertura de Playwright.
- Culpar a #73 del fallo de `progress.spec.ts:566` (retomar offset): ya fallaba antes de #61 y falla igual aislado; no se tocó el lector ni el progreso.

## Watch out
- La lápida (`visibleWhere`) solo mira a los hijos directos: en una cadena de Comentarios eliminados el eslabón del medio no se lista ni se cuenta, y su nieto visible queda huérfano. Sin test.
- El autor de un Comentario oculto lee y puede publicar en toda su rama, también en las Respuestas ajenas. La spec no lo dice: hay que decidirlo.
- Una Respuesta a un Comentario en el nivel de corte no se ve hasta pulsar «Continuar este hilo».
- Sin tests: cursor con huella de otro padre, `limit` 10/50/51 en ramas, y el padre oculto visible para su autor o un Moderador.
- En el test de móvil/escritorio, `getByRole` no admite `hasText`: usar `.filter({ hasText })`. Y con el editor del Hilo y el de la Respuesta a la vez hay dos botones «Publicar»: filtrar por el formulario.

In the code: src/lib/comments.ts (visibleWhere, branchOpen, listReplies, replyThread), src/components/comment-thread.tsx (Item, useCut, Composer), tests/comments.spec.ts (casos #73).
