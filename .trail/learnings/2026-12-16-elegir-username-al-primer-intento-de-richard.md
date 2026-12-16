---
title: "Elegir @username al primer intento de comentar abre un diálogo que comprueba disponibilidad mientras se escribe y conserva el borrador"
author: Richard
date: 2026-12-16
branch: design/theme-uber
cost: { minutes: 12, tokens: 2849777 }
id: l-ed8c2ed6
scope: repo
status: active
src: agent
touches:
  - tests/comments.spec.ts
  - src/components/username-dialog.tsx
  - src/components/comment-thread.tsx
  - src/components/account-settings.tsx
  - src/lib/auth.ts
---

## Decided
- #71: cuando publicar responde 409 USERNAME_REQUIRED, el Hilo abre un diálogo para elegir el @username en vez de mostrar un error. El borrador del Comentario se conserva y, tras guardar, basta con volver a pulsar Publicar.
- La disponibilidad se consulta mientras se escribe (espera de 300 ms) con el endpoint del plugin username de Better Auth. Guardar queda deshabilitado hasta que el nombre sea válido y esté libre. Un 422 de esa consulta significa nombre no válido; cualquier otro fallo se deja a lo que decida el servidor al guardar.
- Los mensajes de error de Better Auth se movieron a un módulo compartido para que Ajustes y el diálogo digan lo mismo.
- El username sigue siendo inmutable: un segundo cambio falla con USERNAME_IS_IMMUTABLE.

## Tried and ruled out
- Verificar con Reticle que el diálogo se cierra tras Guardar: no se pudo, porque la pestaña conectada estaba oculta y limitada, y el replay dio resultado no concluyente. El mismo flujo pasa en Playwright en el Hilo de la Serie y en el del Capítulo.
- Un lease headless de Reticle: la página nunca conectó con el daemon (sdk_never_dialled); se usó la pestaña ya conectada del servidor de desarrollo en el puerto 3001.

## Watch out
- El diálogo se monta fuera del formulario del editor: los eventos de React cruzan el portal, y un submit dentro del diálogo publicaría el Comentario por error.
- `progress.spec.ts:566` y `covers-proxy.spec.ts:46` fallaron en la suite completa y pasaron al correrlos solos. No se averiguó la causa y ninguno toca el diálogo.
- Las cuentas de OAuth sin username pueden entrar y leer, pero no comentar hasta elegirlo.

In the code: src/components/username-dialog.tsx, src/components/comment-thread.tsx (Composer), src/lib/auth-messages.ts, src/components/account-settings.tsx, tests/comments.spec.ts.
