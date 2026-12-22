---
title: "Seleccionar Capítulos en la Serie: el modo vive en el cliente, el estado sale del dispositivo y la casilla de HeroUI exige force en los tests"
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 10, tokens: 2743473 }
id: l-9992dbef
scope: repo
status: active
src: agent
touches:
  - tests/series-download.spec.ts
  - src/components/chapter-selection.tsx
  - "src/app/series/[slug]/page.tsx"
  - docs/agents/issue-tracker.md
  - GLOSSARY.md
  - package.json
  - src/components/chapter-menu.tsx
  - src/lib/downloads.ts
  - tests/downloads.spec.ts
  - docs/specs/offline-pwa.md
---

## Decided
- El modo de selección de la página de la Serie (#51) es un proveedor de cliente; la lista de Capítulos sigue renderizada en el servidor. La selección se guarda por número de Capítulo, no por posición, para que un futuro Rango no dependa del orden ni del mes.
- El estado por Capítulo se lee del manifiesto local (IndexedDB), nunca de la Fuente. Una manual ya descargada queda inactiva y fuera del contador; una automática sigue seleccionable y pasa a manual al descargarse porque newDownload crea siempre origen manual.
- La descarga recorre los Capítulos marcados en orden de lectura, uno a uno, pidiendo el manifiesto de cada uno justo antes de descargarlo.

## Tried and ruled out
- check() de Playwright sobre la casilla de HeroUI sin más: el input queda oculto bajo su label y Playwright lo rechaza por solapado. Se usa check({ force: true }), que es lo que toca el Usuario al pulsar la casilla.
- Leer el motivo del fallo en el trace.zip con grep o unzip: no dio el mensaje. Funcionó repetir el test con --timeout=10000 --reporter=line, que imprime el call log.

## Watch out
- Pendiente en #51: estado de error con Reintentar, Cancelar a mitad de la cola, test del avance Descargando N de M y verificación visual con Reticle. El code-review (Standards y Spec) estaba en curso y el trabajo sin commitear.
- La suite corre sobre el build: tras tocar la Serie hay que ejecutar npm run build:test antes de playwright.

In the code: src/components/chapter-selection.tsx (SelectionProvider, ChapterPick, ChapterState, SelectionBar), src/app/series/[slug]/page.tsx, tests/series-download.spec.ts.
