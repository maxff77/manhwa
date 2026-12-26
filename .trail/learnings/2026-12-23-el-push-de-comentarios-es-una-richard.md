---
title: "El push de Comentarios es una preferencia por cuenta, se envía después de responder y en pruebas se captura en vez de salir"
author: Richard
date: 2026-12-23
branch: main
cost: { minutes: 23, tokens: 3504279 }
id: l-c400c689
scope: repo
status: active
src: agent
touches:
  - tests/comment-push.spec.ts
  - src/lib/notifications.ts
  - src/lib/comments.ts
  - src/ingest/alerts.ts
  - playwright.config.ts
  - docs/specs/alerts.md
  - docs/specs/comments.md
  - prisma/migrations/20261225000000_comment_push/migration.sql
  - prisma/schema.prisma
  - src/app/ajustes/page.tsx
---

## Decided
- #83: el interruptor es de la cuenta, no del dispositivo. Apagarlo no da de baja la suscripción porque las Alertas usan la misma.
- El envío ocurre después de responder, para que publicar no espere al servicio push.
- En pruebas un emisor falso guarda los envíos y la app los expone por HTTP, igual que el email.
- Alertas y Notificaciones comparten el envío (borrar suscripciones muertas, contar fallos).
- #83: el push dice quién respondió o mencionó y lleva un texto fijo. El extracto queda solo en la campana.
- Motivo: la suscripción push solo se da de baja con «Cerrar sesión». Si la sesión caduca o se cierra desde otro dispositivo, el navegador sigue recibiendo los avisos de la cuenta anterior.

## Watch out
- Tras la migración hay que reiniciar el servidor de desarrollo: sigue con el cliente de base viejo y Ajustes responde 500.
- El servidor que sirve el build queda afectado cuando las pruebas reconstruyen con la configuración de test.
- La activación real en un navegador no quedó probada: en la pestaña de Ajustes salió el aviso de que no se pudo activar, sin causa verificada.

In the code:
- src/lib/notifications.ts (pushNotifications), src/lib/comments.ts (after), src/ingest/alerts.ts (sendPush)
- PUSH_SENDER=fake en playwright.config.ts, /api/test/pushes
- La causa sigue abierta: quitar el texto no da de baja esas suscripciones. El aviso aún muestra el @username de quien escribe y enlaza al Comentario.
- El interruptor es de la cuenta y la suscripción del dispositivo: en un segundo dispositivo puede verse encendido sin recibir nada.

- src/lib/notifications.ts (pushNotifications), src/components/account-settings.tsx (signOut, único sitio que llama a unsubscribeFromPush en el cierre de sesión)

## Tried and ruled out
- Enviar el extracto con los spoilers tapados: era la primera versión; la revisión mostró que otra persona en el mismo dispositivo podía leerlo.
