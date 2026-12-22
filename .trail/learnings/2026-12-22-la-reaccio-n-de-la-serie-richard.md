---
title: "La Reacción de la Serie es única gracias a un índice que trata los nulos como iguales, escrito a mano en la migración"
author: Richard
date: 2026-12-22
branch: design/theme-uber
cost: { minutes: 12, tokens: 2533777 }
id: l-fc2b3845
scope: repo
status: active
src: agent
touches:
  - src/components/comment-thread.tsx
---

## Decided
- La Reacción de Hilo de la Serie y la de cada Capítulo comparten una tabla; la de la Serie no lleva Capítulo. Razón: un índice único normal deja repetir filas con ese campo vacío.
In the code: prisma/migrations/20261223000000_thread_reactions (NULLS NOT DISTINCT), model ThreadReaction.

## Watch out
- El esquema de Prisma no expresa esa opción: si se regenera la migración, hay que conservarla a mano.
