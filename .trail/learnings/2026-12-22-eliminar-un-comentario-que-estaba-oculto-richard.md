---
title: "Eliminar un Comentario que estaba oculto lo deja oculto, para no devolver su rama"
author: Richard
date: 2026-12-22
branch: design/theme-uber
cost: { minutes: 1, tokens: 135173 }
id: l-074fddc2
scope: repo
status: active
src: agent
touches:
  - src/lib/comments.ts
  - docs/specs/comments.md
---

## Decided
- #80: eliminar un Comentario oculto marca deletedAt y conserva el estado oculto. Restaurarlo lo deja como lápida.
- Bajo una rama oculta nadie responde, reacciona, reporta ni edita, tampoco el autor ni los Moderadores.
- Con los comentarios bloqueados tampoco se edita un Comentario restaurado.

## Tried and ruled out
- Pasarlo a eliminado: la lápida volvía a mostrar las Respuestas y deshacía la moderación. Lo reprodujo una prueba.

## Watch out
- Quien consulte Comentarios debe mirar deletedAt además del estado.
- La cola solo ofrece bloquear o desbloquear sobre un Reporte abierto, y eliminar resuelve los Reportes.
- La prueba de Reintentar la descarga en la Serie falló una vez en la suite completa y pasó al repetir su archivo solo.

In the code: src/lib/comments.ts (visibleWhere, toLeaf, deleteComment), src/lib/moderation.ts (moderateComment), tests/moderation.spec.ts.
