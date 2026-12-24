---
title: La lista de anuncios de Olympus sale vacía hasta confirmar el ejemplo y el umbral de parecido no está medido con otro número
author: Richard
date: 2026-12-24
branch: main
cost: { minutes: 43, tokens: 3305263 }
id: l-3070b9e8
scope: repo
status: active
src: agent
touches:
  - src/ingest/pages.ts
  - docs/specs/image-pipeline.md
  - prisma/migrations/20261227000000_page_hash/migration.sql
  - prisma/schema.prisma
  - src/ingest/ad-list.ts
  - tests/ingest/ad-pages.spec.ts
  - tests/support/images.ts
---

## Decided
#86: en las 2 primeras y 2 últimas Páginas se compara una huella visual (dHash de 256 bits) con una lista del repositorio; umbral 20. Medido: casi iguales 1, no relacionadas 96 o más. La lista quedó vacía porque nadie confirmó aún que la imagen de ejemplo sea publicidad.
In the code: `src/ingest/ad-list.ts`, `MAX_DISTANCE` en `src/ingest/pages.ts`.
Para llenar la lista de anuncios (#86) se revisan las 2 primeras y 2 últimas Páginas de Capítulos de muchas series, se agrupan las casi idénticas (hasta 20 de 256 bits) y se muestran al Usuario las que salen en más de un Capítulo, para que diga cuáles son publicidad. Una pasada del 2026-12-24 con 34 series y 431 imágenes dio 51 grupos.
In the code: `imageHash` y `MAX_DISTANCE` en `src/ingest/pages.ts`, lista en `src/ingest/ad-list.ts`. El script de la pasada fue temporal y no está en el repositorio.
El Usuario pidió el 2026-12-24 ocultar las 51 candidatas, todas. La imagen de ejemplo queda visible porque mezcla promoción y serie. Esto sustituye lo anotado antes: la lista ya no está vacía. Por nombre de archivo hay créditos y una portada entre las ocultas, aunque #84 pedía seguir viéndolos; se le avisa al Usuario.
In the code: `src/ingest/ad-list.ts`.

## Tried and ruled out
Buscar un par real del mismo anuncio en los Capítulos vecinos de la serie del ejemplo y en otras 25 series: 169 imágenes de otras series, ninguna por debajo de 99. Hace falta que el Usuario pase el enlace.
Dar por anuncio todo lo que se repite: entre los grupos hay también créditos (por el nombre del archivo), que deben seguir viéndose.
Probar en el navegador con la pestaña de fondo: Reticle no puede concluir nada; hubo que abrir un navegador propio.

## Watch out
Si la descarga de una Página falla queda sin huella y no se reintenta mientras no cambie su dirección, así que un anuncio agregado después no la oculta. Volver a calcular la huella no debe pisar las medidas ya guardadas, o una publicidad oculta reaparece.
El Usuario todavía no ha confirmado ninguna candidata. La agrupación solo junta imágenes casi idénticas, así que el mismo anuncio con otro número puede quedar en grupos separados.
Tras la migración, el servidor de desarrollo ya arrancado responde 500 al abrir un Capítulo hasta reiniciarlo. No se confirmó que ningún par de la lista difiera en el número escrito, así que el umbral sigue sin medir para ese caso.
