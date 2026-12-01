---
title: "La barra de «Continúa leyendo» lleva el avance en su valor accesible, no en su etiqueta, y el flujo de la tarjeta se escribió a mano"
author: Richard
date: 2026-12-01
branch: design/theme-uber
cost: { minutes: 14, tokens: 256430 }
id: l-c16eb286
scope: repo
status: active
src: agent
touches:
  - src/app/page.tsx
  - tests/progress.spec.ts
  - docs/specs/catalog.md
  - ".reticle/flows/manhwa-927de0d9/progreso-leer-salir-volver.json"
  - src/components/reader.tsx
---

## Decided
- La barra de avance de la tarjeta lleva «Página N de M» como valor accesible (aria-valuetext, vía `valueLabel` de HeroUI) y una etiqueta genérica «Avance en el Capítulo». Así el enlace de la tarjeta se anuncia «<Serie> Capítulo N Página N de M».
- El flujo Reticle de Progreso vuelve a la home navegando, no con el botón «Inicio» del lector, y lee hasta la penúltima Página (21/22) para crear su propio estado en cada pasada.

## Tried and ruled out
- Poner «Página N de M» en el aria-label de la barra: Chrome, al calcular el nombre del enlace desde su contenido, toma el VALOR de la barra, no su etiqueta. Medido con Playwright `toHaveAccessibleName`: la tarjeta se anunciaba «Academia de la Ascensión Capítulo 2 30%».
- Guardar el flujo con `reticle_flow_save` tras el viaje: solo guardó el último `reticle_act` (1 paso) y relajó «Capítulo 1 · 17/22» a «cualquier número», o sea, un flujo que no prueba la Página.
- Salir del lector con foco + clic en «Inicio»: la barra está oculta tras bajar, y el foco desplaza la ventana antes de salir; el flush de salida guardó una Página menos (14/22 en vez de 15/22). Tarjeta y lector coincidían; la expectativa fija del flujo no.

## Watch out
- Reticle calcula el nombre accesible sin la barra («<Serie> Capítulo 1»): no sirve para afirmar lo que oye un lector de pantalla. Usar `toHaveAccessibleName` en Playwright.
- Una pestaña oculta tiene `requestAnimationFrame` congelado: el lector nunca restaura y Reticle devuelve `unknown`. `npx @reticlehq/server open <url>` abrió una pestaña visible con la sesión del usuario.
- Cuando #42/#43 marquen Leído al llegar al final y la tarjeta ofrezca el siguiente, este flujo (que llega a 21/22) habrá que revisarlo.

In the code:
- src/app/page.tsx: `ContinueItem` (ProgressBar con `valueLabel`), `CoverCard` compartida con `SeriesItem`.
- tests/progress.spec.ts: test «…barra de avance por Páginas…» afirma `aria-valuetext` y el nombre del enlace.
- .reticle/flows/manhwa-927de0d9/progreso-leer-salir-volver.json: escrito a mano, pasos navigate → capitulo-1 → pagina-20 → navigate "/" → continuar-<slug>.
