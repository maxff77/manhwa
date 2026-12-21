---
title: "El total de Reacciones lo mantiene la base de datos, no la aplicación"
author: Richard
date: 2026-12-21
branch: design/theme-uber
cost: { minutes: 18, tokens: 2652640 }
id: l-c0fcb0a0
scope: repo
status: active
src: agent
touches:
  - src/lib/comments.ts
---

## Decided
- El total que ordena «Mejores» lo mantiene un trigger de la base al crear o borrar una Reacción. Razón: borrar una cuenta elimina sus Reacciones en cascada sin pasar por el código de la aplicación.
- Cambiar de emoji actualiza la fila, así que no mueve el total.
In the code: prisma/migrations/20261221000000_comment_reaction_type, src/lib/comments.ts (setReaction, reactionsOf).

## Watch out
- Un Comentario eliminado conserva sus Reacciones: muestra 0 pero «Mejores» lo ordena por el total oculto. Sin resolver.
- Quitar la propia Reacción de un Comentario oculto o eliminado devuelve 404. La spec solo prohíbe las nuevas. Sin decidir.
- La comprobación de estado y la escritura no son atómicas: ocultar a la vez puede dejar entrar una Reacción.
- Un servidor de desarrollo arrancado antes de la migración sigue con el cliente Prisma anterior y responde 500; hay que reiniciarlo.
