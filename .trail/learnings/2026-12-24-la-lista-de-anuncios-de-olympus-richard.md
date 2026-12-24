---
title: La lista de anuncios de Olympus sale vacía hasta confirmar el ejemplo y el umbral de parecido no está medido con otro número
author: Richard
date: 2026-12-24
branch: main
cost: { minutes: 15, tokens: 1008259 }
id: l-3070b9e8
scope: repo
status: active
src: agent
touches:
  - src/ingest/pages.ts
---

## Decided
#86: en las 2 primeras y 2 últimas Páginas se compara una huella visual (dHash de 256 bits) con una lista del repositorio; umbral 20. Medido: casi iguales 1, no relacionadas 96 o más. La lista quedó vacía porque nadie confirmó aún que la imagen de ejemplo sea publicidad.
In the code: `src/ingest/ad-list.ts`, `MAX_DISTANCE` en `src/ingest/pages.ts`.

## Tried and ruled out
Buscar un par real del mismo anuncio en los Capítulos vecinos de la serie del ejemplo y en otras 25 series: 169 imágenes de otras series, ninguna por debajo de 99. Hace falta que el Usuario pase el enlace.

## Watch out
Si la descarga de una Página falla queda sin huella y no se reintenta mientras no cambie su dirección, así que un anuncio agregado después no la oculta. Volver a calcular la huella no debe pisar las medidas ya guardadas, o una publicidad oculta reaparece.
