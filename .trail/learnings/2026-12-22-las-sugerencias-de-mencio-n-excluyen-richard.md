---
title: Las sugerencias de Mención excluyen ramas ocultas y se anuncian sin un segundo aviso de estado
author: Richard
date: 2026-12-22
branch: design/theme-uber
cost: { minutes: 19, tokens: 4339386 }
id: l-24c286b7
scope: repo
status: active
src: agent
touches:
  - tests/mentions.spec.ts
  - src/lib/mentions.ts
  - src/lib/comments.ts
  - src/lib/notifications.ts
  - "src/app/api/series/[slug]/participants/route.ts"
  - "src/app/api/chapters/[chapterId]/participants/route.ts"
  - src/components/mention-field.tsx
  - tests/follow.spec.ts
  - src/components/comment-thread.tsx
---

## Decided
- #78: las sugerencias al escribir @ salen de quienes tienen un Comentario visible en el Hilo, sin contar lo que cuelga de un Comentario oculto. Mirar solo el estado del propio Comentario dejaba ver participantes de ramas que nadie ve.
- El recuento de sugerencias se anuncia con aria-live, no con role=status.

## Tried and ruled out
- role=status en el anuncio: un test de Seguimiento busca el único status de la página de la Serie y encontraba dos.

## Watch out
- La Notificación y las sugerencias resuelven la rama oculta con consultas recursivas distintas.

In the code: listParticipants en src/lib/comments.ts, src/components/mention-field.tsx, tests/follow.spec.ts.
