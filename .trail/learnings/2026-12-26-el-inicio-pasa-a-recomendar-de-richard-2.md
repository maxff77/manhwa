---
title: El inicio pasa a recomendar de forma personal y el catálogo se muda a su propia página; el número de capítulos guardados no sirve para ordenar
author: Richard
date: 2026-12-26
branch: design/serie-pestanas
cost: { minutes: 1, tokens: 155113 }
id: l-3afeb645
scope: repo
status: active
replaces: l-add02fec
src: agent
touches:
  - src/app/page.tsx
  - src/components/site-header.tsx
  - src/ingest/catalog.ts
---

## Decided
- Acordado con el usuario el 2026-12-26, aún sin implementar.
- Inicio: continuar leyendo, una Serie destacada que cambia a diario y explica por qué aparece, recomendadas y últimos capítulos. Buscador, filtros, géneros y la lista completa paginada se van a /catalogo.
- Recomendación personal. Sin cuenta, lo que mejor funciona en general. No recomienda lo empezado, lo seguido, lo marcado como no me gustó ni lo erótico.
- Al registrarse se pueden elegir series famosas, géneros o ambos (se puede saltar), porque mucha gente conoce la serie pero no sabe su género.
- Arranque en frío: unas 30 series famosas; el usuario delegó la elección. La app aún no está publicada.
- Entregas: 1) catálogo aparte, inicio, gustos y recomendación simple; 2) me gustó / no me gustó y señales de lectura; 3) lectores parecidos, cuando haya usuarios.

## Tried and ruled out
- Puntuaciones de MangaDex para el arranque: en una muestra cortada a 19 títulos en español solo 4 coincidieron por nombre y 14 no dieron resultados.
- Ordenar por cantidad de capítulos guardados: en la base local 507 Series sin sincronizar tienen exactamente 40, así que la cuenta está incompleta. El número del capítulo más alto es mejor señal.

## Watch out
- En el catálogo, Solo Leveling se llama «Subo de nivel solo».

In the code:
- `src/app/page.tsx`: hoy es el catálogo completo (`HomePage`, `loadShelves`, `loadContinue`).
- `src/components/site-header.tsx`: `SiteHeader` pasa a Inicio, Catálogo y Biblioteca.
- `src/ingest/catalog.ts`: `chaptersSyncedAt` solo se marca al sincronizar cuando se visita la Serie.
