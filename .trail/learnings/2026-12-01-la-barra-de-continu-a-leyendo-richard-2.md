---
title: "La barra de «Continúa leyendo» lleva el avance en su valor accesible, no en su etiqueta, y el flujo de la tarjeta se escribió a mano"
author: Richard
date: 2026-12-01
branch: design/theme-uber
cost: { minutes: 2, tokens: 22180 }
id: l-b9f9b6bd
scope: repo
status: active
replaces: l-c16eb286
src: agent
touches:
  - src/app/page.tsx
  - ".reticle/flows/manhwa-927de0d9/progreso-leer-salir-volver.json"
---

## Decided
- La barra de la tarjeta lleva «Página N de M» como valor accesible (aria-valuetext) y la etiqueta genérica «Avance en el Capítulo». Así el enlace se anuncia «<Serie> Capítulo N Página N de M».
- El flujo Reticle de Progreso lee hasta la Página 21 y vuelve a la Serie y a la home navegando, no con los enlaces del lector. Prueba que la tarjeta y la Serie caen en la Página guardada. Solo escribe Progreso cuando el guardado es menor: en un replay el lector ya restaura la 21 y bajar hasta ella no cruza el umbral de #40. La escritura la prueban los tests de Progreso.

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
