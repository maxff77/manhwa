---
title: "La destacada del inicio sale solo de las series conocidas y cambia por fecha, sin tarea programada"
author: Richard
date: 2026-12-26
branch: main
cost: { minutes: 1, tokens: 101527 }
id: l-1fb13795
scope: repo
status: active
src: agent
touches:
  - src/lib/featured.ts
  - src/lib/known-series.ts
---

## Decided
- La destacada es la misma para todos durante el día (día UTC) y se elige entre las series conocidas, porque ese conjunto no cambia cuando alguien sigue otra serie a media tarde. Las seguidas o leídas solo entran si no queda ninguna conocida.
- Antes de ofrecer «Empezar a leer», una serie nunca sincronizada se sincroniza una vez, porque sin eso solo tiene la última tanda y el botón abriría un capítulo intermedio. Si la Fuente falla, no sale el botón, por la misma razón.

## Watch out
- La lista de series conocidas usa los slugs de la base local, porque salió de ella; los que no existan en otra base se ignoran en silencio.

In the code: `loadFeatured` en `src/lib/featured.ts`, `KNOWN_SERIES` en `src/lib/known-series.ts`.
