---
title: Llegar a un Comentario desde la campana no cuenta como lectura y la Respuesta se abre como raíz del Hilo
author: Richard
date: 2026-12-22
branch: design/theme-uber
cost: { minutes: 9, tokens: 1220411 }
id: l-785e29f6
scope: repo
status: active
replaces: l-10bf2f72
src: agent
touches:
  - docs/specs/comments.md
  - "src/app/api/comments/[commentId]/route.ts"
  - "src/app/api/notifications/[notificationId]/route.ts"
  - src/app/api/notifications/read-all/route.ts
  - src/app/api/notifications/route.ts
  - src/app/sw.ts
  - src/components/comment-thread.tsx
  - src/components/notification-bell.tsx
  - src/components/reader.tsx
  - src/components/site-header.tsx
---

## Decided
- #77: el permalink de un Comentario lo abre como raíz del Hilo, porque puede estar anidado o fuera de las páginas cargadas. «Volver al Hilo completo» quita el hash para que la misma Notificación pueda reabrirlo.
- Llegar al Hilo del Capítulo por permalink no marca Leído ni guarda posición. Al volver a las Páginas, la lectura cuenta desde lo más arriba a lo que se suba.
- Una Notificación con un ancestro oculto no se lista ni cuenta como no leída; un ancestro eliminado no estorba.
- Las Notificaciones van solo con red en el service worker, para no servir las de otra sesión.

## Watch out
- covers-proxy.spec.ts:46 y progress.spec.ts:566 fallan en la suite completa también en el commit anterior a #77.
- El salto al Comentario se hace una sola vez: contenido que cargue después por encima podría desplazarlo (inferido, sin comprobar).
- El lector tiene cabecera propia y no lleva campana.

In the code: src/lib/notifications.ts (listableWhere, notifyReply), src/lib/comments.ts (getComment), src/components/comment-thread.tsx (hash #comentario-<id>), src/components/reader.tsx (byPermalink, arriving), src/app/sw.ts.
