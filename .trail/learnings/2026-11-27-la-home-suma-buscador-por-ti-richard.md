---
title: La home suma buscador por título y filtro de estado; los carriles siguen siendo la vista sin criterios
author: Richard
date: 2026-11-27
branch: design/theme-uber
cost: { minutes: 73, tokens: 12333677 }
id: l-86ee407e
scope: repo
status: active
replaces: l-c5bd27fa
src: agent
touches:
  - src/app/api/series/route.ts
  - src/app/page.tsx
  - src/components/catalog-search.tsx
  - src/components/genre-filter.tsx
  - src/components/status-filter.tsx
  - tests/api-series.spec.ts
  - tests/home.spec.ts
  - docs/specs/search.md
  - docs/specs/catalog.md
  - src/components/site-header.tsx
---

## Decided
- El ticket #25 (2026-11-27) trae a la home el buscador por título que el rediseño del 2026-11-26 había dejado fuera a propósito («solo diseño», va en otro ticket). Ese otro ticket es #25: la exclusión era de alcance, no una decisión de producto, y ya no aplica.
- La estructura de estantería se conserva intacta para la visita sin criterios: carril «Últimos capítulos» (20 Series) + un carril por cada uno de los 3 géneros más populares, deduplicados entre carriles. Con `q`, `genre` o `status` en la URL la home pasa a rejilla de resultados (hasta 50) con recuento total.
- Los tres criterios viven en la URL y se combinan: OR dentro de un mismo filtro, AND entre filtros distintos. Cada control conserva los demás parámetros y borra `cursor` al cambiar cualquier criterio.
- En modo búsqueda la rejilla ordena por relevancia (exacto > prefijo > resto), igual que `GET /api/series`; sin términos ordena por último Capítulo. Antes la home filtrada siempre ordenaba por último Capítulo y eso contradecía search.md.

## Tried and ruled out
- Índice en tabla (una Serie por fila con miniatura): descartado por el usuario; las portadas, que dan el color en un tema monocromo, quedaban pequeñas.
- Feed agrupado por día («Hoy», «Ayer»…): descartado; con el Catálogo ingerido por backfill casi todo cae en el mismo día.
- Carriles de género sin deduplicar: Acción cubre 759 de 896 Series y su carril repetía casi entero «Últimos capítulos».
- `useOptimistic` para el valor del buscador: el submit leía el valor viejo y la URL no cambiaba. Estado local (`useState` + `useEffect` sobre `q`) sincronizado con la URL; el valor viaja al enviar, no en cada tecla.

## Watch out
- El filtro de géneros necesita JS (TagGroup es cliente): antes de hidratar, tocar un chip no navega. «Ver todo» y «Quitar filtros» sí funcionan sin JS.
- En los tests los géneros son filas de un grid: `getByRole("row", { name: "Acción", exact: true })`. El buscador es `getByRole("searchbox", { name: "Buscar Series" })` y el filtro de estado un `button` llamado «Estado» que abre options.
- El escape de `%`, `_` y `\` está duplicado en la API y en la home (dos sitios, misma regex). Si aparece un tercero, extraerlo.
- La home ignora los `status` inválidos en la URL en vez de responder 400 como la API: es una página, no el endpoint. Si se quiere paridad, hay que decidir qué renderiza un 400 en la home.

In the code:
- `src/components/catalog-search.tsx`, `src/components/status-filter.tsx`, `src/components/genre-filter.tsx`, `src/app/page.tsx` (`loadSeries(where, limit, orderBy)`), `src/app/api/series/route.ts`.
- Specs: `docs/specs/search.md`, `docs/specs/catalog.md`. Tests: `tests/api-series.spec.ts`, `tests/home.spec.ts`.
