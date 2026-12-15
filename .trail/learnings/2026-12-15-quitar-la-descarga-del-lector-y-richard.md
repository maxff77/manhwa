---
title: "Quitar la Descarga del lector y del menú dejó la revalidación a desactualizado solo en el lector, y el aviso de cuota llena pasó a la selección de la Serie"
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 14, tokens: 2267168 }
id: l-56cac6d5
scope: repo
status: active
src: agent
touches:
  - src/components/chapter-menu.tsx
  - tests/support/descargar.ts
  - src/components/reader.tsx
  - tests/downloads.spec.ts
  - tests/preload.spec.ts
  - tests/progress-offline.spec.ts
  - tests/read.spec.ts
  - src/components/chapter-selection.tsx
  - docs/agents/issue-tracker.md
  - GLOSSARY.md
---

## Decided
En #53 el lector y el menú del Capítulo ya no tienen ninguna acción ni marca de Descarga; descargar solo se hace seleccionando en la Serie (#50, #51). El lector sigue leyendo la copia local cache-first y reconciliando a `desactualizado`, porque eso es lectura, no acción de Descarga. El aviso de cuota llena (#35) vivía en el lector y se movió a la cola de la selección, porque era la única ruta que descargaba y el test de #35 lo exige. Los tests que descargaban desde el lector usan ahora un helper común que abre la Serie, pulsa Seleccionar, marca el Capítulo y pulsa Descargar (1).

## Tried and ruled out
Reescribir el flujo de Reticle que descargaba desde el lector: se borró con git rm y no hay reemplazo por selección; queda pendiente de verificar con Reticle contra la app corriendo. El flujo de borrado con confirmación se conservó.

## Watch out
El menú del Capítulo revalidaba el manifiesto al abrirse; al quitarlo, un Capítulo que la Fuente cambió solo pasa a `desactualizado` cuando el Usuario abre ese Capítulo en el lector con red. La Serie solo lee el manifiesto local, así que puede seguir mostrando Descargado hasta entonces. El test de `desactualizado` en downloads.spec.ts se reescribió con esa secuencia: abrir el lector, volver a la Serie y volver a descargar por selección.
La suite corre sobre el build: tras tocar componentes cliente hay que correr `npm run build:test` antes de Playwright, o los tests ven el código viejo.

In the code: src/components/reader.tsx, src/components/chapter-menu.tsx, src/components/chapter-selection.tsx, tests/support/descargar.ts, tests/downloads.spec.ts, tests/read.spec.ts.
