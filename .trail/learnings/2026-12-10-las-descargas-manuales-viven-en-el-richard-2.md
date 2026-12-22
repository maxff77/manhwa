---
title: Las Descargas manuales viven en el dispositivo y se revalidan al abrir con red
author: Richard
date: 2026-12-10
branch: design/theme-uber
cost: { minutes: 73, tokens: 29569805 }
id: l-61f00e0d
scope: repo
status: active
replaces: l-de1efc50
src: agent
touches:
  - src/lib/downloads.ts
  - src/components/reader.tsx
  - src/components/downloads-section.tsx
  - src/components/chapter-menu.tsx
  - src/app/sw.ts
  - tests/downloads.spec.ts
  - tests/support/images.ts
---

## Decided
- Las Descargas (#34) son estado local del navegador: el manifiesto por Capítulo vive en IndexedDB (`manhwa-downloads`, store `chapters`) y los bytes de cada Página en Cache Storage (`offline-pages`) bajo `/api/offline/pages/<pageId>`. No hay tabla en el servidor ni estado sincronizado entre dispositivos.
- El proxy reenvía el cuerpo del origen tal cual (`new Response(upstream.body)`), sin bufferizar. Next sirve el Route Handler con transfer-encoding chunked y DESCARTA Content-Length, así que el tamaño se mide del cuerpo guardado en el cliente, no de la cabecera. Al guardar se persiste `Content-Length` con ese tamaño medido, para poder volver a contarlo sin releer el cuerpo.
- **Revalidación al abrir con red (antes diferida, ahora construida):** `reconcileDownload(record, pages)` compara los ids del manifiesto fresco con los de la copia; si difieren, el Capítulo pasa a `desactualizado` y se ofrece «Volver a descargar». Hasta entonces se sirve la copia LOCAL, nunca los ids frescos apuntados al proxy.
- El lector guarda el manifiesto fresco en un ref aparte (`freshManifest`): lo que se pinta es la copia local, así que «volver a descargar» tiene que partir del fresco o las Páginas nuevas nunca se piden.
- Volver a descargar borra de Cache Storage las Páginas que ya no están en el manifiesto nuevo y recalcula `bytes` desde cero sumando también las que ya estaban guardadas; si no, quedaban huérfanas y el uso total salía por debajo de lo real.
- El menú del Capítulo revalida en CADA apertura (`if (!open || downloading) return`), no solo la primera: con `download` ya cargado nunca volvía a pedir el manifiesto y un Capítulo cambiado se quedaba «Listo» para siempre.
- Un Capítulo descargado se lee cache-first incluso online. Sin red se reconstruye el manifiesto desde IndexedDB (sin vecinos ni lista completa de Capítulos: degradación aceptada).
- Los tres puntos de borrado (Biblioteca, lector y menú del Capítulo) abren un AlertDialog. offline-pwa.md: «lo manual nunca se borra sin confirmación».
- Un Capítulo a la vez mediante una cadena de promesas en memoria; 4 Páginas en paralelo dentro de él.
- El SW tiene `setCatchHandler` global acotado por pathname: un miss de caché con la red caída devuelve 504 para `/api/offline/pages/`, así el lector pinta su placeholder normal en vez de una imagen muda.

## Tried and ruled out
- Apuntar los ids del manifiesto FRESCO al proxy cuando la copia está `listo`: si la Fuente añadió Páginas, el upsert crea filas con id nuevo (`@default(cuid())`) que no están en Cache Storage. Con red el proxy responde 502; sin red el `<img>` recibe net::ERR_FAILED. Era el fallo real detrás de «no funciona la app».
- `catchHandler` por regla en `runtimeCaching`: no existe en el tipo `RuntimeCaching` (tsc TS2353). La única vía es `serwist.setCatchHandler`, y su callback debe ser async (devuelve `Promise<Response>`).
- Medir el tamaño con Content-Length del proxy: Next lo descarta. Se mide del cuerpo y se persiste la cabecera en la entrada de caché.
- Pasar los `bytes` viejos al volver a descargar: `downloadNow` los recalcula, así que se contaban dos veces.
- Poner el botón de Descarga como `<button>` dentro de un `Dropdown.Item`: roba el teclado y el clic al menú de React Aria.
- Pintar el botón de Descarga con un ref: cambiar un ref dentro de un efecto no vuelve a renderizar. Hace falta estado.
- Añadir el cache-buster `?retry=N` a una Página descargada: rompe el match exacto de URL del service worker. Solo se aplica al hotlink.

## Watch out
- En los tests de navegador la sesión tiene que vivir en la pestaña, no solo en el `request` de Playwright: son contextos distintos.
- El service worker solo se registra en producción: los tests de Descargas necesitan `serviceWorkers: "allow"` y correr sobre el build (`npm run build:test` antes).
- Reticle no puede apagar la red desde el SDK siempre activo. La mitad «apagar la red y leer» se prueba en Playwright; el criterio pide Reticle y esa parte sigue sin cubrirse con él.
- Quedan fuera de #34 y siguen pendientes: cola persistida reanudable, cuota/evicción y Precarga automática.

In the code: src/lib/downloads.ts (`reconcileDownload`, `downloadNow`), src/components/reader.tsx (`fromLocal`, `freshManifest`), src/components/chapter-menu.tsx (`manifestRef`, `openMenu`), src/app/sw.ts (`setCatchHandler`), tests/downloads.spec.ts (cache-first online y desactualizado).
