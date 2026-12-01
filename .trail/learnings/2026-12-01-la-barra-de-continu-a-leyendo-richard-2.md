---
title: "La barra de «Continúa leyendo» lleva el avance en su valor accesible, no en su etiqueta, y el flujo de la tarjeta se escribió a mano"
author: Richard
date: 2026-12-01
branch: design/theme-uber
cost: { minutes: 9, tokens: 70286 }
id: l-b9f9b6bd
scope: repo
status: active
replaces: l-c16eb286
src: agent
touches:
  - src/app/page.tsx
  - ".reticle/flows/manhwa-927de0d9/progreso-leer-salir-volver.json"
  - docs/specs/catalog.md
  - tests/progress.spec.ts
---

## Decided
- La barra de la tarjeta lleva «Página N de M» como valor accesible (aria-valuetext) y la etiqueta genérica «Avance en el Capítulo». Así el enlace se anuncia «<Serie> Capítulo N Página N de M».
- El flujo Reticle de Progreso lee hasta la Página 21 y vuelve a la Serie y a la home navegando, no con los enlaces del lector. Prueba que la tarjeta y la Serie caen en la Página guardada. Solo escribe Progreso cuando el guardado es menor: en un replay el lector ya restaura la 21 y bajar hasta ella no cruza el umbral de #40. La escritura la prueban los tests de Progreso.
- La tarjeta de «Continúa leyendo» muestra el estado de la Serie («En emisión») bajo el título y sobre la barra. El ticket #39 solo quitaba el último Capítulo publicado y su fecha; el usuario pidió (2026-12-01) devolver el estado.

## Tried and ruled out
- «Página N de M» en el aria-label: Chrome nombra el enlace con el VALOR de la barra, no con su etiqueta (medido con `toHaveAccessibleName`: «…Capítulo 2 30%»).
- `reticle_flow_save` tras el viaje: guardó solo el último paso y relajó «17/22» a «cualquier número».
- Salir con foco + clic en «Inicio» del lector: con la barra oculta, el foco desplaza la ventana y el flush de salida guarda una Página menos.

## Watch out
- El nombre accesible que calcula Reticle omite la barra; para lo que oye un lector de pantalla, usar Playwright.
- Una pestaña oculta congela requestAnimationFrame: el lector no restaura y Reticle da `unknown`. `npx @reticlehq/server open <url>` trae una pestaña visible con la sesión.
- Salir del lector por un enlace (onClickCapture) ya no lo cubre ningún flujo Reticle, solo los tests de Progreso. Cuando #42/#43 marquen Leído al final y ofrezcan el siguiente Capítulo, revisar este flujo.

In the code:
- src/app/page.tsx: `ContinueItem` (ProgressBar con `valueLabel`).
- .reticle/flows/manhwa-927de0d9/progreso-leer-salir-volver.json: pasos escritos a mano.
- El flujo Reticle de Progreso sale rojo («drift») cuando el Usuario de desarrollo lee otro Capítulo de esa Serie: la tarjeta abre ese Capítulo, que es lo correcto, y el flujo espera el Capítulo 1. No se arregla solo: la pestaña guarda en local la Página 20 del Capítulo 1, el lector restaura ahí y bajar hasta la 21 no supera el umbral de #40, así que no escribe Progreso.
- Para volver a verde: leer de nuevo ese Capítulo 1 más allá de su Página guardada, o darle al flujo un Usuario y una Serie propios en la base de desarrollo.

- src/app/page.tsx: `ContinueItem`, línea `text-xs text-muted` con `STATUS_LABEL[series.status]`.
- .reticle/flows/manhwa-927de0d9/progreso-leer-salir-volver.json: Serie el-jugador-que-no-puede-subir-de-nivel-2, Capítulo 1, «21/22».
