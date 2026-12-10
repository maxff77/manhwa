---
title: Las Descargas manuales viven en el dispositivo y una manual nunca se borra sin confirmación
author: Richard
date: 2026-12-10
branch: design/theme-uber
cost: { minutes: 150, tokens: 67186769 }
id: l-de1efc50
scope: repo
status: active
src: agent
touches:
  - ".reticle/flows/manhwa-927de0d9/drive-a-signed-in-usuario-deletes-a-download-from-the.json"
  - ".reticle/intent/drive-a-signed-in-usuario-deletes-a-down/intent.json"
  - ".reticle/flows/manhwa-927de0d9/drive-con-sesi-n-el-usuario-descarga-un-cap-tulo-desde.json"
  - ".reticle/intent/drive-borrar-una-descarga-desde-la-bibli/intent.json"
  - ".reticle/intent/drive-con-sesi-n-el-usuario-descarga-un/intent.json"
  - src/components/chapter-menu.tsx
  - src/components/downloads-section.tsx
  - src/components/reader.tsx
  - tests/downloads.spec.ts
---

## Decided
- Las Descargas (#34) son estado local del navegador: el manifiesto por Capítulo vive en IndexedDB (`manhwa-downloads`, store `chapters`) y los bytes de cada Página en Cache Storage (`offline-pages`) bajo `/api/offline/pages/<pageId>`. No hay tabla en el servidor ni estado sincronizado entre dispositivos.
- El proxy reenvía el cuerpo del origen tal cual (`new Response(upstream.body)`), sin bufferizar. Next sirve el Route Handler con transfer-encoding chunked y DESCARTA Content-Length, así que el tamaño se mide del cuerpo guardado en el cliente, no de la cabecera.
- Un Capítulo descargado se lee cache-first incluso online: el lector sustituye las URLs del manifiesto por la clave del proxy cuando la copia está `listo`. Sin red reconstruye el manifiesto desde IndexedDB (sin vecinos ni lista completa de Capítulos: degradación aceptada para #34).
- Los tres puntos de borrado (Biblioteca, lector y menú del Capítulo) abren un AlertDialog. offline-pwa.md: «lo manual nunca se borra sin confirmación». Cancelar deja la copia intacta.
- Un Capítulo a la vez mediante una cadena de promesas en memoria; 4 Páginas en paralelo dentro de él.

## Tried and ruled out
- Medir el tamaño con Content-Length del proxy: Next lo descarta (medido con una sonda dentro del arnés). El test afirma los bytes reales del cuerpo.
- Poner el botón de Descarga como `<button>` dentro de un `Dropdown.Item`: roba el teclado y el clic al menú de React Aria. La Descarga es un ítem de acción normal y su estado vive en el componente padre, porque el menú cierra al activar el ítem.
- Pintar el botón de Descarga con `loggedIn.current` (un ref): cambiar un ref dentro de un efecto no vuelve a renderizar y el botón nunca aparecía con sesión iniciada. Hace falta estado.
- Añadir el cache-buster `?retry=N` a una Página descargada: rompe el match exacto de URL del service worker y vuelve a pedirla al proxy. Solo se aplica al hotlink.
- Editar a mano un flujo Reticle commiteado para añadirle el paso del diálogo: el replay lo marca `data_bound` y no reproducible. Se condujo el recorrido de nuevo y se guardó el flujo que el propio daemon escribió.

## Watch out
- En los tests de navegador la sesión tiene que vivir en la pestaña, no solo en el `request` de Playwright: son contextos distintos y el lector pide `/progress` con las cookies de la página. El enlace de verificación se abre con `page.goto`.
- El service worker solo se registra en producción: los tests de Descargas necesitan `serviceWorkers: "allow"` y correr sobre el build (`npm run build:test` antes), no sobre el código fuente.
- Reticle no puede apagar la red desde el SDK siempre activo (`reticle_network_mock` exige CDP) y un lease sobre `next start` no lleva SDK. La mitad «apagar la red y leer» del criterio se prueba en Playwright (`tests/downloads.spec.ts`), no en Reticle.
- Quedan fuera de #34 y siguen pendientes: cola persistida reanudable, estado `desactualizado`, cuota/evicción y Precarga automática.

In the code: src/lib/downloads.ts, src/app/api/offline/pages/[pageId]/route.ts, src/components/downloads-section.tsx, src/components/chapter-menu.tsx, src/components/reader.tsx, tests/downloads.spec.ts, tests/offline-pages.spec.ts. Commits 02a05b5, fa4b49a, 20bcfde.
