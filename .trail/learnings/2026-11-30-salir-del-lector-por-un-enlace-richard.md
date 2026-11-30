---
title: Salir del lector por un enlace interno pisaba el Progreso con la posición de la ruta destino
author: Richard
date: 2026-11-30
branch: design/theme-uber
cost: { minutes: 197, tokens: 71378724 }
id: l-9d189955
scope: repo
status: active
src: agent
touches:
  - tests/progress.spec.ts
  - "src/app/api/series/[slug]/progress/route.ts"
  - src/app/page.tsx
  - src/components/reader.tsx
  - ".reticle/flows/manhwa-927de0d9/la-home-carga-sin-errores.json"
  - ".reticle/flows/manhwa-927de0d9/progreso-leer-salir-volver.json"
  - src/app/api/series/route.ts
  - ".reticle/flows/manhwa-927de0d9/drive-opening-a-chapter-on-the-development-server-show.json"
  - ".reticle/flows/manhwa-927de0d9/drive-en-el-lector-tocar-el-t-tulo-de-la-serie-en-la-b.json"
---

## Decided
El lector guarda el Progreso en el propio evento de scroll (síncrono) y recuerda la última posición viva. Un clic en cualquier enlace cierra el guardado: a partir de ahí solo se envía esa posición viva, nunca se vuelve a leer el DOM.

## Tried and ruled out
- Leer la posición dentro del `requestAnimationFrame` del scroll: al navegar, Next ya restauró el scroll de la ruta destino y ese frame describía otra Página (medido: salir desde la Página 10 guardaba la 9, y con las figuras desmontadas, la 0).
- Guardar en el cleanup del efecto leyendo `indexAt(window.scrollY)`: Next desmonta las figuras antes del cleanup, `offsetTop` vale 0 y la búsqueda binaria devuelve la Página 0.
- Comprobar `figures.current.some(Boolean)` o `isConnected` como guardia: no basta, el scroll de la navegación llega con las figuras aún conectadas pero la ventana ya en otra posición.
- Marcar «saliendo» también al ocultar la pestaña: ocultar no cierra el lector; al volver se sigue leyendo y hay que seguir guardando.

## Watch out
- El envío pendiente del throttle debe mandar la Página que se pidió, no la del DOM cuando dispara el temporizador.
- `sentPage` arranca en la Página que el servidor ya tiene para ESE Capítulo: si arranca en -1, el flush de salida reenvía la posición recién restaurada y pisa la de otro dispositivo.
- Un flujo Reticle que afirme «leer, salir y volver» necesita empezar sin Progreso guardado: con una fila previa, el lector restaura esa Página y el paso de scroll no produce la esperada.

In the code:
- src/components/reader.tsx: `onClickCapture` en fase de captura sobre `document` marca `leaving` si el clic cae en un `<a>`; `save(y)` recibe la `y` del evento; `flush()` solo manda `live.page`.
- Reproducción: abrir un Capítulo con sesión, saltar a la Página 11, pulsar «Volver a la Serie» y leer la fila `progress` — antes quedaba page 0 o 9, ahora queda 10.
- .reticle/flows/manhwa-927de0d9/progreso-leer-salir-volver.json cubre el viaje completo; requiere borrar las filas de `progress` de la base de desarrollo antes de reproducir.
