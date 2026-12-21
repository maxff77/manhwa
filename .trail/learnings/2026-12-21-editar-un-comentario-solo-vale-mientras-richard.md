---
title: Editar un Comentario solo vale mientras está visible y durante 15 minutos
author: Richard
date: 2026-12-21
branch: design/theme-uber
cost: { minutes: 19, tokens: 3067117 }
id: l-bf39a1fa
scope: repo
status: active
src: agent
touches:
  - src/lib/comments.ts
  - src/components/comment-thread.tsx
---

## Decided
- #75: solo el autor edita, durante 15 minutos desde que publica. El servidor decide; el navegador solo usa su reloj para ofrecer el botón.
- Lo oculto, lo eliminado y las ramas cerradas al autor no se editan (404). La spec no lo pedía: se añadió para que no se reescriba lo ya moderado.

## Watch out
- Después de una migración hay que reiniciar el servidor de desarrollo: sigue con el cliente de Prisma anterior y la API de Comentarios responde 500.
- La tabla en la base se llama `comments`, no como el modelo.
- Huecos conocidos: con el reloj del navegador muy adelantado no aparece «Editar»; el autor de un ancestro oculto o un Moderador aún puede editar su Respuesta dentro de esa rama.

In the code: src/lib/comments.ts (editComment), src/lib/comment-edit.ts, src/components/comment-thread.tsx (Editor).
