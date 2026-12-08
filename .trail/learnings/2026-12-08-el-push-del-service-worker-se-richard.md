---
title: "El push del service worker se prueba con el canal chromium y el payload en texto plano, no en base64"
author: Richard
date: 2026-12-08
branch: design/theme-uber
cost: { minutes: 136, tokens: 67834453 }
id: l-f3b4f0c6
scope: repo
status: active
src: agent
touches:
  - ".env.example"
  - docs/specs/alerts.md
  - package-lock.json
  - package.json
  - scripts/poll-alerts.ts
  - src/app/api/push/subscriptions/route.ts
  - src/app/sw.ts
  - src/components/account-settings.tsx
  - src/components/follow-button.tsx
  - src/composition.ts
---

## Decided
- El handler `push` del SW (#33) se prueba en Chromium con CDP `ServiceWorker.deliverPushMessage`. Dos límites del arnés, medidos con sondas, no de la app:
  - El binario headless por defecto de Playwright NIEGA el permiso de notificaciones aunque se conceda con `grantPermissions`, `Browser.grantPermissions` o `Browser.setPermission` con `browserContextId`: `Notification.permission` sigue «denied» y `showNotification` rechaza. Solo el canal `chromium` lo respeta.
  - `deliverPushMessage.data` llega al worker como TEXTO PLANO. Enviarlo en base64 hace que `event.data.json()` lance dentro del handler y no se muestre nada: el test pasaba a creer que el handler no existía.
- `ServiceWorker.enable` no devuelve las registrations: llegan por el evento `workerRegistrationUpdated`. Pedirlas como valor de retorno deja el test esperando un id que nunca llega.
- Chromium no expone ningún comando CDP para `notificationclick` (probados `dispatchNotificationEvent`, `ServiceWorker.dispatchEvent`, `Notification.click`, `Browser.clickNotification`: ninguno existe). El clic se dispara dentro del worker con `context.serviceWorkers()[0].evaluate`, construyendo el `ExtendableEvent` con la notificación viva y capturando la promesa que el handler pasa a `waitUntil` para esperarla.
- En `notificationclick` se navega ANTES de enfocar. `client.focus()` rechaza con «Not allowed to focus a window» cuando el gesto no viene de una notificación real del SO, y ese rechazo abortaba la navegación entera: la pestaña se quedaba donde estaba. `navigate()` sí funciona sin foco; el `focus()` posterior es best-effort.
- El conjunto de Capítulos que se anuncia es POR Seguimiento, no el mayor entre todos: quien empezó a seguir después del primer Capítulo nuevo no debe recibir un cuerpo que nombre Capítulos que ya conocía. Los Seguimientos con el mismo conjunto comparten payload y envío.
- La query exterior del poller decide si la Serie se sondea (algún Seguimiento con alertas); la interior decide a quién se avisa (`where: { alerts: true }`). Sin el segundo filtro, quien apagó las alertas recibía el aviso igual.
- El emisor de push se cablea en el composition root pero lee las claves VAPID en el ENVÍO, no al construirse: `instrumentation.ts` llama al root al arrancar la app, y exigir VAPID ahí tumbaría la app entera —y el arnés, que no las configura— por unas claves que solo usa el job.

## Tried and ruled out
- Conceder el permiso con `permissions: ["notifications"]` en el contexto, con `baseURL`, antes o después de abrir el documento, tras `reload()`, con contexto nuevo, con el flag `--unsafely-treat-insecure-origin-as-secure`: todo medido «denied». El canal `chromium` fue lo único que dio «granted».
- Adjuntar una sesión CDP al target del service worker para evaluar dentro: `Target.attachToTarget` devuelve sessionId pero Playwright no expone cómo enviar por él (`newCDPSession` sobre un Worker responde «expected Page or Frame»; `Target.sendMessageToTarget` rechaza con flat protocol). `worker.evaluate` es la API pública que sí llega.
- Registrar un SW propio desde un blob URL para aislar el comportamiento del payload: el navegador no lo registra.
- Entregar el push sin pestaña abierta para probar `openWindow`: el dominio `ServiceWorker` deja de existir en la sesión de navegador.
- Un solo payload con el conjunto mayor de Capítulos para todos los destinatarios: contradice la línea base por Seguimiento.
- Recortar a 120 DESPUÉS de invertir el orden: dejaba los 120 más viejos de lo pedido, no los más recientes.

## Watch out
- Un `notifications: []` tras `deliverPushMessage` no prueba que falte el handler: comprobar primero el permiso y el formato del payload. El bundle servido sí llevaba `addEventListener("push"` y `showNotification` mientras el test fallaba.
- El adapter falso entrega los Capítulos del más reciente al más viejo (invierte el array de fixtures). Pasar las fixtures ya invertidas hace que el conocido corte el recorrido antes de ver el nuevo, y el test falla sin que el job esté mal.
- `web-push` es CJS sin export default: bajo ESM real (`tsx` corre el script) `import webPush from "web-push"` lanza «does not provide an export named 'default'». Va `import * as webPush`.
- El jitter de ±20 % se aplica también a COMPLETED (7 días): un test que acote la cadencia semanal entre 6 y 8 días falla con 8,1. Las bandas van de 0,8× a 1,2×.

In the code:
- tests/push-sw.spec.ts: `test.use({ serviceWorkers: "allow", permissions: ["notifications"], channel: "chromium" })`; `registrationId` por evento; `data: JSON.stringify(...)` sin base64.
- src/app/sw.ts: `await client.navigate(target)` antes de `client.focus().catch(() => {})`.
- src/ingest/alerts.ts: `follows: { where: { alerts: true }, ... }`, grupos por conjunto de externalIds, `fresh.slice(0, MAX_NEW_CHAPTERS)` antes de `reverse()`.
- src/lib/push.ts: claves leídas dentro del closure de envío; `import * as webPush`.
- src/composition.ts: `push: (s, p) => (sender ??= createPushSender())(s, p)`.
- Sonda descartada: cdp-probe.ts (borrada).
- Verificado: typecheck limpio, ingesta 56 passed, app 199 passed. Commit 26e9a27.
