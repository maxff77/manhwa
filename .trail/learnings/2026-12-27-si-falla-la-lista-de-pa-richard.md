---
title: "Si falla la lista de Páginas de un Capítulo se guarda un registro en Error sin Páginas, para que se pueda Reintentar"
author: Richard
date: 2026-12-27
branch: main
cost: { minutes: 18, tokens: 2479439 }
id: l-4a7a1a0c
scope: repo
status: active
src: agent
touches:
  - src/components/chapter-selection.tsx
  - tests/series-download.spec.ts
---

## Decided
- Cuando la descarga falla antes de tener la lista de Páginas, se guarda un registro en Error sin Páginas. Sin registro el Capítulo no mostraba Error ni Reintentar, aunque #55 lo pide.
- Si ya había una copia guardada de ese Capítulo, no se toca: un fallo de red no debe pisar lo que ya está descargado.

## Watch out
- Los tests de Playwright corren sobre el build: tras cambiar código de la app hay que reconstruir, o el test nuevo sigue fallando con el código viejo.

In the code: src/components/chapter-selection.tsx (run, rama catch), tests/series-download.spec.ts (test del manifiesto que falla).
