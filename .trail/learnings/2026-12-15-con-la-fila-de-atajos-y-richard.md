---
title: "Con la fila de atajos y la barra fija, check({ force: true }) pulsa sobre la barra y no marca la casilla sin dar error"
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 22, tokens: 4410707 }
id: l-cbcdf069
scope: repo
status: active
src: agent
touches:
  - tests/series-download.spec.ts
  - src/components/chapter-selection.tsx
  - "src/app/series/[slug]/page.tsx"
  - tests/tmp-debug.spec.ts
  - tests/support/descargar.ts
  - tests/downloads.spec.ts
  - tests/preload.spec.ts
  - "src/app/api/series/[slug]/progress/route.ts"
  - DESIGN.md
  - docs/specs/offline-pwa.md
---

## Decided
En #54 se añadió una fila de atajos (Todos, Los que no he leído, Del Capítulo donde voy en adelante, Rango) sobre la lista de Capítulos. Esa fila empuja la primera casilla hacia abajo, y con la ventana por defecto de Playwright (720 px de alto) queda justo bajo la barra fija inferior. Se resolvió de dos maneras: la barra lleva un hueco debajo para que los últimos Capítulos no queden tapados, y los tests centran la casilla antes de pulsarla.

## Tried and ruled out
- Culpar al manejador de la pulsación larga (ChapterItem) o a la fila de atajos como código: se descartó con una bisección (quitar el manejador, volver a un li simple, ocultar la fila). Solo ocultar la fila hacía pasar el test, y document.elementFromPoint sobre la casilla devolvió un botón de la barra, no el input.
- Subir el alto de la ventana en los tests (1280x900) sirve para series-download.spec.ts, pero no basta para los otros specs que descargan.

## Watch out
- check({ force: true }) no comprueba solapado: el clic cae en la barra y Playwright falla con Clicking the checkbox did not change its state, sin decir quién tapa. Si vuelve a salir, mirar elementFromPoint en el centro de la casilla antes de tocar el código.
- Las pruebas que marcan una casilla deben centrarla antes con scrollIntoView({ block: center }). Ya lo hacen tests/support/descargar.ts, tests/downloads.spec.ts y tests/preload.spec.ts.
- Los fallos de typecheck de esta sesión fueron míos y pasajeros (una prop progressId sin desestructurar y una línea de bisección temporal), no hay lección ahí.
- Pendiente: la pulsación larga solo se probó con eventos táctiles sintéticos, no en un dispositivo real, y el ratón queda excluido a propósito.

In the code: src/components/chapter-selection.tsx (SelectionShortcuts, ChapterItem, SelectionBar y su hueco), src/app/series/[slug]/page.tsx, tests/support/descargar.ts, tests/series-download.spec.ts.
