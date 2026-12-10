---
title: "El push del service worker se prueba con el canal chromium y el payload en texto plano, no en base64"
author: Richard
date: 2026-12-08
branch: design/theme-uber
cost: { minutes: 297, tokens: 190656188 }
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
- Al verificar #33 conduciendo Seguir/dejar de seguir sobre la app corriendo, Reticle auto-guardó dos flujos. Se borraron antes de cerrar, con sus directorios de intent y su entrada en el índice.
- El primero repetía un viaje ya commiteado con anclas idénticas y expectativas más débiles: solo «aparece el switch» y «aparece el botón Seguir», sin afirmar el PUT/DELETE 204 ni el paso por la Biblioteca. Guardarlo añadía una segunda copia menos exigente del mismo recorrido.
- El segundo era un control de investigación sobre el panel Compartir de una Colección concreta de la base de desarrollo: su ruta y su texto esperado llevan ese id y ese título, así que en otra base falla en el primer paso aunque la app esté bien.
- El veredicto `verified: yes` del drive sigue siendo la prueba de este cambio; lo que no se conserva es el archivo que el daemon escribió de paso.
- `ServiceWorker.deliverPushMessage` es best-effort en Chromium: una de cada varias entregas no dispara el evento `push` y no deja rastro. Medido con sondas dentro del test: permiso «granted», worker «activated», cero `workerErrorReported`, cero versiones nuevas, y la lista de notificaciones vacía.
- Aparecía solo bajo carga: 1 de 6 con `--repeat-each`, 2 de 199 en la suite completa; nunca aislado ni con dos archivos juntos. Por eso no se puede diagnosticar como fallo de la app.
- El arreglo es reintentar el ENVÍO hasta que la Alerta aparece (`deliverUntilShown`, 5 intentos con espera de 2 s), más esperar al worker «activated» y no solo a `navigator.serviceWorker.ready`. La afirmación final sigue exigiendo título, cuerpo, tag y URL exactos, y el clic sigue navegando al Capítulo.
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` se resuelve al CONSTRUIR: un build sin la clave dejaba al navegador con «no-key» para siempre aunque el `.env` del servidor la tuviera. Medido: ni `.env` ni `build:test` la fijaban, y ningún test lo detectaba porque el arnés tampoco la configura.
- La pública la sirve `GET /api/push/vapid` desde `VAPID_PUBLIC_KEY`, la misma variable que firma los envíos del job. El cliente la pide ahí antes de `pushManager.subscribe`. Se quitó la variable `NEXT_PUBLIC_*` del `.env.example`: una sola fuente.
- Sin fallback a otra variable: servir una clave distinta de la que firma dejaría la suscripción inservible (el navegador se suscribe a un par que el emisor no usa).
- Sin clave configurada el endpoint responde 503 explícito, no una clave vacía que el cliente tomaría por válida.
- El spec dejó de decir que el poller sale 1 sin claves: el emisor las lee en el envío, así que registra `push-failed` y la pasada sigue; los Capítulos quedan detectados.
- `pushManager.subscribe()` rechaza con «no active Service Worker» mientras el worker sigue instalando: `register()` resuelve al empezar la instalación, no al activar. El cliente ahora espera a que el registro tenga un worker ACTIVO (`waitActive`) antes de suscribirse; sin esa espera el primer clic en Seguir de un dispositivo nuevo perdía la suscripción.
- `navigator.serviceWorker.ready` NO resuelve si no hay SW registrado: con los service workers bloqueados el reintento de Ajustes se colgaba sin aviso. Se pide el registro con `getRegistration()` y, si no existe, se registra el mismo `/serwist/sw.js` que usa la app.
- La clave pública VAPID se sirve en tiempo de ejecución (`GET /api/push/vapid` desde `VAPID_PUBLIC_KEY`, la misma que firma los envíos). Un `NEXT_PUBLIC_*` se hornea al construir: un build sin la clave dejaba al navegador con «no-key» para siempre aunque el servidor la tuviera, y ningún test lo detectaba porque el arnés tampoco la configuraba.
- El arnés inyecta claves VAPID de prueba en `webServer.env` para que el endpoint sirva 200 y la ruta real de suscripción quede ejercitada.
- La barra densa ya no pinta «@nombre» como texto (solo la inicial): la señal de sesión iniciada en los tests es el nombre accesible del enlace a Ajustes, «Ajustes de <username>». Anclar el texto visible dejaba 16 tests rojos tras el rediseño de la cabecera, sin ningún fallo de la app.
- El camino real de suscripción del cliente NO se puede probar de punta a punta en el arnés headless: `pushManager.subscribe()` rechaza con «Registration failed - permission denied» aunque `Notification.permission` sea «granted», `navigator.permissions.query` diga «granted» y `showNotification` funcione. La causa es la ausencia de servicio push real (FCM/APNs) en ese navegador, no un fallo de permiso ni del código.
- Por eso el test del reintento de Ajustes afirma que el control existe, recorre el camino real y produce un aviso visible; no afirma una suscripción creada. Es el límite honesto del arnés, no una comprobación relajada.
- El comentario de ese test describía la causa vieja (los service workers bloqueados dejaban `ready` sin resolver). Ya no aplica: el cliente registra el SW él mismo y el arnés sirve la clave pública, así que el camino llega hasta `subscribe()`. Un comentario que explica un mecanismo que ya no existe manda a la siguiente sesión a investigar lo incorrecto.
- Un replay de Reticle escribe sobre los archivos de flujo e intent que YA están commiteados: marcas de `learned` (`cleanRuns`, `read-server-fault`) y timestamps de `provenBy`. Eso es resultado de una corrida, no trabajo del cambio. Se revierte con `git checkout HEAD --` antes de cerrar.
- Medido en el replay del viaje de Seguimiento: el daemon bajó `cleanRuns` de 1 a 0, añadió `read-server-fault` por un `GET /api/push/vapid → 503`, y reescribió `provenBy.at`/`verdictId`/`updatedAt` del intent. Ninguno de esos datos describe la app; describen esa sesión.
- El 503 era real pero del entorno: el `.env` de desarrollo no tenía claves VAPID. Se generó un par local y se añadió al `.env` (ignorado por git); el endpoint pasó a 200 sin reiniciar el dev server. La contradicción desapareció al re-conducir.
- Lo que sí se conserva de un drive es el veredicto, no el archivo: el viaje volvió a dar `verified: yes` (2 de 2 pasos) en un contexto scriptable.

## Tried and ruled out
- Conceder el permiso con `permissions: ["notifications"]` en el contexto, con `baseURL`, antes o después de abrir el documento, tras `reload()`, con contexto nuevo, con el flag `--unsafely-treat-insecure-origin-as-secure`: todo medido «denied». El canal `chromium` fue lo único que dio «granted».
- Adjuntar una sesión CDP al target del service worker para evaluar dentro: `Target.attachToTarget` devuelve sessionId pero Playwright no expone cómo enviar por él (`newCDPSession` sobre un Worker responde «expected Page or Frame»; `Target.sendMessageToTarget` rechaza con flat protocol). `worker.evaluate` es la API pública que sí llega.
- Registrar un SW propio desde un blob URL para aislar el comportamiento del payload: el navegador no lo registra.
- Entregar el push sin pestaña abierta para probar `openWindow`: el dominio `ServiceWorker` deja de existir en la sesión de navegador.
- Un solo payload con el conjunto mayor de Capítulos para todos los destinatarios: contradice la línea base por Seguimiento.
- Recortar a 120 DESPUÉS de invertir el orden: dejaba los 120 más viejos de lo pedido, no los más recientes.
- Commitear los dos flujos porque el drive dio veredicto real: el veredicto prueba la app en esa sesión, no que el archivo se reproduzca en otra base o dentro de un mes.
- Dejar el flujo redundante «por si aporta cobertura»: sus expectativas son un subconjunto de las del viaje commiteado, así que solo puede pasar cuando el otro también pasa.
- Borrar solo los archivos de flujo: quedan registros huérfanos en el índice y en el directorio de intent del sujeto.
- Esperar solo al estado «activated»: el fallo intermitente seguía igual, así que la causa no es un worker a medio instalar.
- Culpar al permiso de notificaciones o a una versión vieja del SW: las sondas dieron «granted», «activated» y ninguna actualización de versión en el momento del fallo.
- Reproducirlo con dos archivos de test juntos (PWA offline + push): 8 passed; el orden de la suite no lo explica.
- Relajar la comprobación a «hay alguna notificación» o subir el timeout del poll: ninguna de las dos ataca una entrega que nunca ocurrió, y la primera escondería un handler roto.
- Dejar `NEXT_PUBLIC_VAPID_PUBLIC_KEY` como única vía: funciona solo si quien construye tiene la clave, y el fallo es silencioso («no-key») en vez de un error visible.
- Fallback `VAPID_PUBLIC_KEY ?? NEXT_PUBLIC_VAPID_PUBLIC_KEY` en el endpoint: permite servir una clave que no es la que firma.
- Esperar solo a `navigator.serviceWorker.ready`: no resuelve sin registro y el aviso de Ajustes nunca aparecía.
- Registrar y suscribir de inmediato: medido «no active Service Worker»; hace falta la espera al estado «activated».
- Dejar los tests anclando «@ana_lectora» / «Lectora OAuth» como texto de la barra: el rediseño los borró; el nombre accesible del enlace sobrevive y sigue identificando la sesión.
- Diagnosticar el rechazo como permiso denegado: medido con sondas, permiso «granted», worker «activated» y `showNotification` mostrando una notificación real en el mismo contexto donde `subscribe()` rechazaba.
- Esperar solo a `navigator.serviceWorker.ready`: no resuelve sin registro previo y el aviso nunca aparecía.
- Registrar y suscribir de inmediato: rechaza con «no active Service Worker» mientras el worker instala.
- Commitear el flujo tal como lo dejó el replay: metería en el repo el estado de una corrida local (un 503 de un `.env` incompleto) como si fuera una propiedad del flujo.
- Conducir sobre la pestaña del usuario en segundo plano: `throttled: true` y el veredicto sale `unknown` («this tab is throttled and has not rendered»). No prueba nada; hace falta `npx @reticlehq/server open <url>`.
- Afirmar el `net` PUT/DELETE 204 en el primer clic tras abrir el contexto: la ventana de observación arranca donde el SDK se engancha, así que una petición previa nunca se captura y el `no` es del arnés, no de la app. Afirmar el estado resultante (switch presente / botón «Seguir») sí da veredicto.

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
- Antes de borrar, comparar (ancla, acción) contra los viajes ya commiteados, no el nombre: los nombres autogenerados no dicen qué cubren.
- Comprobación barata después: cruzar cada id del índice contra los archivos de flujo y las claves de los intent.json; aquí 84 entradas, 0 sin archivo y 0 sin registro.
- Un flujo cuyo `intentDerived` es true y no lleva `intentId` propio es señal de auto-guardado sin viaje declarado: revisar su `startPath` antes de commitearlo.

- Borrados: `.reticle/flows/manhwa-927de0d9/drive-the-switch-alertas-de-cap-tulos-nuevos-appears-t-series-lo.json` y `drive-control-sin-cambios-el-panel-compartir-se-abre-a.json`, más `.reticle/intent/drive-control-sin-cambios-el-panel-compa/`.
- `.reticle/intent/index.json` restaurado con `git checkout HEAD --`.
- Viaje que ya cubre el recorrido: `drive-a-signed-in-usuario-follows-a-serie-from-its-pag.json` (navigate + PUT 204 + «Siguiendo» + Biblioteca + DELETE 204 + «Seguir»).
- El script de live de la herramienta de diseño en el layout tampoco entró en ningún commit: comprobado con `git grep` sobre HEAD.
- Un `getNotifications()` vacío tras `deliverPushMessage` no prueba que falte el handler: comprobar permiso, estado del worker y formato del payload antes de tocar el código del SW.
- Reintentar el envío es legítimo porque lo que se afirma es el resultado visible, no cuántas entregas hicieron falta. Si el handler estuviera roto, los 5 intentos fallarían igual y el test seguiría rojo.

- tests/push-sw.spec.ts: `deliverUntilShown(cdp, page, origin, registrationId, payload)` con 5 intentos y `expect.poll(..., { timeout: 2_000 })`; espera a `reg.active.state === "activated"`.
- Verificado tras el cambio: typecheck limpio, push-sw 8 passed con `--repeat-each=4`, suite de la app 199 passed. Commit 442c583.
- Sonda descartada: probe-push-flake.ts (borrada); 6 navegadores nuevos dieron 6 de 6 entregas correctas, lo que descartó el permiso como causa.
- Los 11 fallos de `account-settings-ui.spec.ts` con la cabecera del rediseño en curso NO son de este cambio: la barra nueva ya no pinta `@username`, y esos tests anclan `barra(page).getByText("@ana_lectora")`. Comprobado stashando solo `site-header.tsx`, reconstruyendo y repitiendo: 12 passed.
- Un cambio en una ruta nueva necesita `npm run build:test` antes de correr Playwright: el arnés sirve `next start` sobre el build existente.

- src/app/api/push/vapid/route.ts: `process.env.VAPID_PUBLIC_KEY`, 503 sin ella, `Cache-Control: public, max-age=3600`.
- src/lib/push-client.ts: `fetch("/api/push/vapid")` antes de pedir el permiso.
- tests/push-subscriptions.spec.ts: el endpoint nuevo se prueba sin sesión (503 en el arnés).
- Verificado: typecheck limpio, push-subscriptions 7 passed, ingesta 56 passed, app 200 passed. Commit c0c0539.
- `pushManager.subscribe` puede rechazar con «Registration failed - permission denied» aunque `Notification.permission` sea «granted» y `showNotification` funcione: es el navegador sin servicio push real (FCM/APNs) en headless, no un fallo de permiso ni del código. Medido con sondas: permiso granted, worker activated, showNotification OK, subscribe rechazado.
- Los fallos de Ajustes/auth/oauth tras el rediseño de la cabecera eran de anclaje, no de la app: comprobado stashando solo `site-header.tsx`, reconstruyendo y repitiendo (12 passed).

- src/lib/push-client.ts: `waitActive(registration)` espera `state === "activated"` (rechaza en «redundant»); `getRegistration() ?? register("/serwist/sw.js")`; fetch a `/api/push/vapid` antes de pedir el permiso.
- playwright.config.ts: `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT` de prueba en `webServer.env`.
- tests/{account-settings-ui,auth-ui,account-ui,oauth-ui}.spec.ts: `sesionIniciada(page)` = banner link `{ name: "Ajustes de <username>" }`.
- Verificado: typecheck limpio, ingesta 56 passed, app 200 passed. Commit a89cdf9.
- Antes de tocar el código de suscripción por un rechazo de `subscribe()`, comprobar las tres cosas por separado: permiso, estado del worker y si el navegador tiene servicio push. Las dos primeras pueden estar bien y la tercera ser la causa.
- Un comentario de test que nombra un mecanismo concreto envejece con el código: revisarlo cuando el camino cambia, no solo cuando el assert cambia.

- tests/account-settings-ui.spec.ts («Ajustes ofrece reintentar las Alertas…»): el comentario ahora describe el rechazo de Chromium sin servicio push.
- src/lib/push-client.ts: `getRegistration() ?? register("/serwist/sw.js")` + `waitActive(registration)` antes de `pushManager.subscribe()`.
- Verificado: typecheck limpio; account-settings-ui 12 passed. Commit f547fc0.
- Antes de revertir, comprobar de quién es el residuo: los intents restantes nombraban `src/components/site-header.tsx` y otro `runId`, o sea de otra sesión concurrente. Revertir solo lo propio.
- Un `request-never-settled` en un paso que sí sostuvo su expectativa no es un fallo: el `router.refresh()` puede seguir en vuelo cuando la UI ya cambió.

- Revertidos: `.reticle/flows/manhwa-927de0d9/drive-a-signed-in-usuario-follows-a-serie-from-its-pag.json` y `.reticle/intent/drive-a-signed-in-usuario-follows-a-seri/intent.json` con `git checkout HEAD --`.
- `.env` (ignorado, `.gitignore:22`): `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT` locales; `curl http://localhost:3001/api/push/vapid` pasó de 503 a 200.
- Verificado tras todo: typecheck limpio, ingesta 56 passed, app 201 passed en `dd3a474`.
