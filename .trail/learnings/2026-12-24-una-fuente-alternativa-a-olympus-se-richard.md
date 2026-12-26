---
title: "Una fuente alternativa a Olympus se busca solo para las portadas, las imágenes de los capítulos siguen saliendo de Olympus"
author: Richard
date: 2026-12-24
branch: main
cost: { minutes: 29, tokens: 841006 }
id: l-51a2ff3a
scope: repo
status: active
src: agent
touches:
  - src/sources/olympus.ts
  - src/ingest/pages.ts
---

## Decided
- El usuario aclaró el 2026-12-24 que no quiere reemplazar las imágenes de los capítulos. La pregunta sobre otra API era solo por las portadas o miniaturas.
- Sigue sin decidir qué hacer con las portadas. Se propuso dejar las de Olympus y cambiar a mano las que no gusten, sin respuesta todavía.

## Tried and ruled out
- Buscar portadas por el título en español casi no encuentra nada. En una muestra al azar de 25 series, por título exacto normalizado, AniList encontró 1 y MangaDex 2 (2 en total entre ambas). No demuestra que las demás series no estén en esas fuentes.

## Watch out
- MangaDex exige dar crédito y no permite anuncios ni servicios de pago.
- El filtro de publicidad dentro de los capítulos es otro tema y sigue pendiente de confirmación.

In the code: la portada de Olympus se resuelve en `src/sources/olympus.ts` (`toSummary`).
