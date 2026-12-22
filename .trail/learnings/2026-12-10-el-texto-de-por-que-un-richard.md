---
title: El texto de por qué un dispositivo no recibe Alertas vive en un solo sitio y el alta comprueba la respuesta del servidor
author: Richard
date: 2026-12-10
branch: design/theme-uber
cost: { minutes: 184, tokens: 94284639 }
id: l-72b9102e
scope: repo
status: active
src: agent
touches:
  - src/lib/push-client.ts
  - src/components/follow-button.tsx
  - src/components/account-settings.tsx
  - src/app/api/push/subscriptions/route.ts
  - src/app/sw.ts
  - src/ingest/alerts.ts
  - src/lib/push.ts
  - docs/specs/alerts.md
  - tests/push-sw.spec.ts
  - tests/account-settings-ui.spec.ts
---

## Decided
- El texto de por qué un dispositivo no recibe Alertas vive en UNA función compartida (`pushMessage` en `src/lib/push-client.ts`). Dos copias —página de la Serie y Ajustes— se desincronizaban al retocar una.
- El alta comprueba `response.ok`: sin eso un 401/500 se reportaba como «subscribed» y el dispositivo nunca recibía nada. Motivo nuevo: `failed`.
- La explicación corta del permiso va ANTES del clic en Seguir: el diálogo del navegador no puede llegar sin contexto.
- La sección del spec que describe el payload se titula «Envío del aviso». «Notificación» es otro concepto del glosario (aviso in-app de una Respuesta o Mención), y «Alerta» como título hace que `trail check` lea la línea de agrupación como el digest cross-Serie descartado en v1.
- Los archivos de flujo e intent que el daemon de verificación reescribe se revierten ANTES de cerrar, y hay que volver a mirar el árbol DESPUÉS de cerrar la sesión: `session end` los vuelve a escribir. Revertir solo tras el drive no basta.

## Tried and ruled out
- Fechar Capítulos a mano para tener dos líneas base en UNA pasada: el job lee el `createdAt` de las filas que acaba de insertar y `createMany` lo fija en «ahora». Crear el Seguimiento desde el adapter entre páginas tampoco sirve: la lista de Seguimientos es la foto que trajo la selección de vencidos.
- Afirmar el rechazo «Not allowed to open a window» como prueba de la rama `openWindow`: solo probaría el bloqueo del arnés. Se envuelve `clients.openWindow` y se afirma la URL con que el handler lo llamó.
- Confiar en un único `git checkout HEAD --` tras conducir el viaje: medido, `reticle_session { action: "end" }` reescribió otra vez `.reticle/intent/index.json`, el intent del viaje de Seguimiento y recreó el flujo auto-guardado que ya se había borrado. El orden que funciona es: revertir → end → mirar `git status` → revertir y borrar de nuevo.
- Guardar el flujo auto-guardado del drive: duplica un viaje ya commiteado con expectativas más débiles (solo «aparece el switch»), sin afirmar el PUT/DELETE 204.

## Watch out
- El arnés de la app usa el binario headless por defecto y no concede `notifications`: `requestPermission()` responde «denied» y el cliente corta ANTES de registrar el SW. Un comentario que diga que llega a `pushManager.subscribe()` manda a investigar lo incorrecto.
- Para ejercitar el alta rechazada o la baja al cerrar sesión hay que sustituir `navigator.serviceWorker.getRegistration` y `Notification.permission` desde `addInitScript`/`evaluate`.
- `tests/progress.spec.ts:566` falla intermitente en la suite completa y pasa aislado; comprobado con `git stash` que falla igual sin este cambio.
- Un `verified: yes` por paso no implica un run verde: el informe de `end` agrega TODAS las afirmaciones de la corrida, incluidas las de intentos fallidos previos (una pestaña throttled y un clic sobre el botón ya en «Siguiendo»). El resultado global puede decir failed con los pasos buenos probados.
- Lo que se conserva de un drive es el veredicto, no los artefactos: marcas `learned`, timestamps de `provenBy` y flujos nuevos describen esa sesión, no la app.

In the code:
- Revertidos dos veces: `.reticle/intent/index.json`, `.reticle/intent/follow/intent.json`, `.reticle/intent/drive-a-signed-in-usuario-follows-a-seri/intent.json` con `git checkout HEAD --`.
- Borrado tras el end: `.reticle/flows/manhwa-927de0d9/drive-a-signed-in-usuario-follows-a-serie-from-its-pag-666bfc.json`.
- Los `??` que quedan en `.reticle/` son del 8 dic, anteriores a este trabajo: no se tocan.
