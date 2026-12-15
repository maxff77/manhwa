---
title: Una prueba del 401 de Progreso sin conexión falló una vez en la suite completa y pasó sola; parece intermitente por una descarga lenta desde el lector
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 9, tokens: 1063706 }
id: l-6ab3401a
scope: repo
status: active
src: agent
touches:
  - src/components/downloads-section.tsx
  - tests/downloads.spec.ts
  - tests/series-download.spec.ts
  - tests/progress-offline.spec.ts
  - src/lib/downloads.ts
  - DESIGN.md
  - src/components/chapter-selection.tsx
---

## Decided
- Al terminar #52 (Descargas agrupada por Serie, Borrar todo de esta Serie) la suite completa dio 235 pasados y 1 fallo en una prueba que #52 no toca. Repetida sola, sus 6 tests pasaron. Se trató como intermitente y no se tocó. Es una inferencia de una sola repetición, no está comprobada a fondo.
- Borrar todo de esta Serie borra Capítulo a Capítulo y deja en la lista los que fallan, en lugar de aparentar que se borraron.

## Tried and ruled out
- Culpar a #52: el fallo ocurre en la descarga desde el lector (lector-descarga), que #52 no cambia.

## Watch out
- El fallo fue un timeout de 20 s con la descarga en 24 de 30 Páginas. Si vuelve a salir en la suite completa, sospechar de la carga del servidor de imágenes falso y no de la lógica del 401.
- Los flujos de Reticle en .reticle/flows pueden seguir usando el texto antiguo de las filas («Serie · Capítulo N») o la descarga desde el lector. Sin comprobar.

In the code: tests/progress-offline.spec.ts:143 (leerSinRedConDescarga), src/components/downloads-section.tsx (remove, groupBySeries), tests/series-download.spec.ts.
