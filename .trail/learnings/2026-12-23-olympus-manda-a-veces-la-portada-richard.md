---
title: Olympus manda a veces la portada sin dominio y el adaptador la convierte en URL completa
author: Richard
date: 2026-12-23
branch: main
cost: { minutes: 4, tokens: 576845 }
id: l-cf0b93e4
scope: repo
status: active
src: agent
touches:
  - src/sources/olympus.ts
  - src/lib/image-url.ts
  - src/ingest/catalog.ts
  - src/ingest/pages.ts
---

## Decided
El adaptador de Olympus resuelve la portada contra el dominio de Olympus antes de entregarla, porque el catálogo empezó a mandar rutas sin dominio y guardadas así el proxy de portadas responde 502. Las filas ya guardadas en la base local se corrigieron a mano.
In the code: `toSummary` en src/sources/olympus.ts usa `new URL(item.cover, BASE)`; prueba en tests/contract/olympus-cover.spec.ts.
Una portada vacía o que no es http(s) no reemplaza la guardada, porque una portada anterior que quizá funcione es mejor que borrarla. Un Capítulo con alguna Página así cuenta como fallo de la Fuente, porque de otro modo se sobrescribirían Páginas buenas. Se descartó detener la actualización de la Serie, porque también frenaría título y estado. Los fallos al entregar imágenes se registran con la URL de origen y el motivo, porque el 502 solo no decía la causa.
In the code: `isWebUrl` y `logImageFailure` en src/lib/image-url.ts; `usableCover` en src/ingest/catalog.ts; src/ingest/pages.ts; prueba en tests/ingest/unusable-images.spec.ts.

## Tried and ruled out
Resolver contra el host de imágenes de las portadas antiguas (img.imolbl1.site): responde 404 para estas rutas; solo olympusxyz.com las sirve.

## Watch out
Otras bases (no locales) con portadas que empiezan por `/` necesitan la misma corrección, o esperar a la siguiente pasada de ingesta.
In the code: `update series set "coverSourceUrl" = 'https://olympusxyz.com' || "coverSourceUrl" where "coverSourceUrl" like '/img/%'`.
Solo valida la forma de la URL, porque no se pide la imagen al guardar: una dirección bien formada que responda 404 se guarda igual y solo aparece en el registro como `image-failed`.
