---
title: El lector solo escribe Progreso cuando el Usuario baja más allá de la Página donde empezó la visita
author: Richard
date: 2026-12-01
branch: design/theme-uber
cost: { minutes: 20, tokens: 247549 }
id: l-9e4a4cca
scope: repo
status: active
src: agent
touches:
  - tests/progress.spec.ts
  - src/components/reader.tsx
---

## Decided
- Regla de #40: en cada visita a un Capítulo, el lector no escribe Progreso hasta que la Página viva supera la Página de inicio (la primera o la restaurada). Se calcula al terminar la restauración, así que el salto de restauración nunca cuenta. Abrir, rozar, ocultar la pestaña o salir antes del umbral no escriben. Cruzado, todo sigue igual: throttle de 5 s, envío al ocultar, flush al salir.
- El umbral vive dentro de `sendProgress`, no en `save`: el offset local en IndexedDB se sigue guardando aunque no se cruce.

## Tried and ruled out
- Tests negativos que solo esperan «1/30» antes de actuar: ese texto ya está en el estado inicial, antes de que termine la restauración. Si el test actúa mientras `restoring` es true, pasa también con el código viejo, en vacío. Los tests esperan a que aparezca la posición local en IndexedDB, que solo escribe `save()` con el lector ya restaurado.
- Verificar con Reticle en la pestaña del navegador del usuario: Chrome congela el rAF en pestañas ocultas y la restauración del lector depende de él. Cuatro reproducciones de «leer, salir y volver» dieron unverifiable porque la pestaña volvía a quedar detrás de la terminal.

## Watch out
- La Página 0 empieza bajo la barra sticky (~56 px). Los primeros píxeles de scroll anotan offset 0.
- Releer hacia arriba (restaurado en la Página 12, subir a la 5) nunca escribe: cumple «supera la Página donde empezó», es la letra del spec.
- Restaurar desde la Página del servidor sin medidas guardadas usa `DEFAULT_RATIO`. Si las Páginas de arriba cargan más bajas y el navegador no ancla el scroll, la ventana puede cruzar el umbral sin que el Usuario se mueva. No está comprobado en Safari.
- `npx @reticlehq/server open <url>` abre la URL en el navegador por defecto, no en un contexto propio de Reticle.

In the code:
- src/components/reader.tsx: `startPage` y `pastStart` en el efecto de guardado; `startPage = indexAt(window.scrollY)` en el rAF de restauración.
- tests/progress.spec.ts: `posicionLocal(page, chapterId)` lee `manhwa-reader` / `pos`; tests «abrir un Capítulo y salir sin bajar…», «ocultar la pestaña antes de bajar…», «el salto de restauración no escribe…».
