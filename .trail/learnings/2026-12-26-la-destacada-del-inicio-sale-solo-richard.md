---
title: "La destacada del inicio sale solo de las series conocidas y cambia por fecha, sin tarea programada"
author: Richard
date: 2026-12-26
branch: main
cost: { minutes: 16, tokens: 873870 }
id: l-1fb13795
scope: repo
status: active
src: agent
touches:
  - src/lib/featured.ts
  - src/lib/known-series.ts
  - ".reticle/intent/drive-el-bot-n-empezar-a-leer-de-la-seri/intent.json"
  - ".reticle/intent/index.json"
  - ".reticle/intent/series/intent.json"
  - docs/specs/catalog.md
  - tests/featured.spec.ts
  - src/components/featured-series.tsx
  - src/lib/image-url.ts
---

## Decided
- La destacada es la misma para todos durante el día (día UTC) y se elige entre las series conocidas, porque ese conjunto no cambia cuando alguien sigue otra serie a media tarde. Las seguidas o leídas solo entran si no queda ninguna conocida.
- Antes de ofrecer «Empezar a leer», una serie nunca sincronizada se sincroniza una vez, porque sin eso solo tiene la última tanda y el botón abriría un capítulo intermedio. Si la Fuente falla, no sale el botón, por la misma razón.
- La comprobación de «Empezar a leer» se declara con la ruta exacta y sin exigir consola limpia, porque las imágenes de la Fuente pueden fallar por causas ajenas al cambio.

## Watch out
- La lista de series conocidas usa los slugs de la base local, porque salió de ella; los que no existan en otra base se ignoran en silencio.

In the code: `loadFeatured` en `src/lib/featured.ts`, `KNOWN_SERIES` en `src/lib/known-series.ts`.

## Tried and ruled out
- Poner `*` al final de la ruta esperada: falló con «route changed to .../capitulo/1, expected .../capitulo/*», porque el asterisco no se trató como comodín.
- Exigir consola sin errores al abrir un Capítulo: falló con 502 en tres Páginas. La que se probó tampoco respondía pidiéndola directo a la Fuente.

In the code: verificación con `reticle_act_and_wait` sobre `FeaturedSeries` en `src/components/featured-series.tsx`; el proxy que responde 502 es `streamImage` en `src/lib/image-url.ts`.
