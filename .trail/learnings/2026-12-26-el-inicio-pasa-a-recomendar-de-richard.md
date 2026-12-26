---
title: El inicio pasa a recomendar de forma personal y el catálogo se muda a su propia página; el arranque usa una lista de series famosas aprobada a mano
author: Richard
date: 2026-12-26
branch: design/serie-pestanas
cost: { minutes: 1, tokens: 71176 }
id: l-add02fec
scope: repo
status: active
src: agent
touches:
  - src/app/page.tsx
  - src/components/site-header.tsx
---

## Decided
- Acordado con el usuario el 2026-12-26, aún sin implementar.
- Inicio: continuar leyendo, una Serie destacada que cambia a diario y explica por qué aparece, recomendadas y últimos capítulos. Buscador, filtros, géneros y la lista completa paginada se van a /catalogo.
- Recomendación personal. Sin cuenta, lo que mejor funciona en general. No recomienda lo empezado, lo seguido, lo marcado como no me gustó ni lo erótico.
- Al registrarse se pueden elegir series famosas, géneros o ambos (se puede saltar), porque mucha gente conoce la serie pero no sabe su género.
- Arranque en frío: unas 30 series famosas propuestas desde el catálogo y aprobadas por el usuario; el resto por número de capítulos y actualización reciente. La app aún no está publicada.
- Entregas: 1) catálogo aparte, inicio, gustos y recomendación simple; 2) me gustó / no me gustó y señales de lectura; 3) lectores parecidos, cuando haya usuarios.

## Tried and ruled out
- Puntuaciones de MangaDex para el arranque: en una muestra cortada a 19 títulos en español solo 4 coincidieron por nombre y 14 no dieron resultados.

## Watch out
- En el catálogo, Solo Leveling se llama «Subo de nivel solo»: buscar las famosas por su título en español.

In the code:
- `src/app/page.tsx`: hoy es el catálogo completo (`HomePage`, `loadShelves`, `loadContinue`).
- `src/components/site-header.tsx`: `SiteHeader` pasa a Inicio, Catálogo y Biblioteca.
