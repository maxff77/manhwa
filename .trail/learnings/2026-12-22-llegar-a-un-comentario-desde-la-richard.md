---
title: Llegar a un Comentario desde la campana no cuenta como lectura y la Respuesta se abre como raíz del Hilo
author: Richard
date: 2026-12-22
branch: design/theme-uber
cost: { minutes: 12, tokens: 2782850 }
id: l-10bf2f72
scope: repo
status: active
src: agent
touches:
  - tests/notifications.spec.ts
  - src/lib/notifications.ts
  - src/app/api/notifications/route.ts
  - "src/app/api/notifications/[notificationId]/route.ts"
  - src/app/api/notifications/read-all/route.ts
  - src/lib/comments.ts
  - src/components/notification-bell.tsx
  - src/components/comment-thread.tsx
  - src/components/reader.tsx
  - src/app/sw.ts
---

## Decided
- #77: el permalink de un Comentario lo abre como raíz del Hilo, porque puede estar anidado o fuera de las páginas cargadas.
- El Hilo del Capítulo va al final del lector: llegar allí por permalink no debe marcar Leído ni mover el Progreso.
- Una Notificación con un ancestro oculto no se lista ni cuenta como no leída; un ancestro eliminado no estorba. Se resuelve con una consulta recursiva.
- Las Notificaciones van solo con red en el service worker, para no servir las de otra sesión.

## Watch out
- Tras entrar por permalink, releer desde arriba en esa misma visita no guarda Progreso (límite aceptado en el código).
- Al escribir esto el cambio no tiene commit y la revisión de código sigue en curso.

In the code: src/lib/notifications.ts (listable), src/lib/comments.ts (getComment), src/components/comment-thread.tsx (hash #comentario-<id>), src/components/reader.tsx (save), src/app/sw.ts.
