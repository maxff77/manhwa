---
title: "El lector marca Leído al llegar al final por scroll; si la restauración deja al Usuario en el final, tiene que salir y volver"
author: Richard
date: 2026-12-01
branch: design/theme-uber
cost: { minutes: 14, tokens: 277158 }
id: l-ff77dbf3
scope: repo
status: active
src: agent
touches:
  - docs/specs/v1.md
  - "src/app/api/series/[slug]/progress/route.ts"
  - src/components/reader.tsx
  - tests/progress.spec.ts
  - "src/app/series/[slug]/page.tsx"
---

## Decided
- «Llegar al final» es: la última Página bajo el borde superior (el contador en N/N) o la última Página entera a la vista. La segunda condición cubre una última Página corta (un trozo final del corte de la tira), que nunca llega arriba y dejaría el Capítulo sin marcar.
- Cuenta llegar, no estar: el lector guarda si ya estaba en el final tras la restauración. Si la restauración lo deja ahí, rozar no marca; hay que salir del final y volver. No se usa el umbral de Progreso de #40 (que solo deja escribir al pasar la Página de inicio), porque con él un Capítulo restaurado en la última Página no se podría marcar en esa visita.
- Una sola petición por Capítulo: el lector guarda en memoria los Leídos que devuelve GET progress y añade el Capítulo actual al marcarlo.

## Tried and ruled out
- Solo «Página actual = última»: falla con una última Página más baja que la pantalla menos la barra de fin.

## Watch out
- Una pestaña de `next dev` abierta antes del cambio puede seguir con el módulo viejo del lector aunque el servidor ya sirva el nuevo: el primer intento con Reticle dio 0 PUT de Leído. La pista fue la línea de origen que da Reticle (reader.tsx:494, la del archivo viejo, frente a :527 en el nuevo). Recargar la pestaña lo arregla.
- Verificar con Reticle en la base de desarrollo marca de verdad un Capítulo y mueve el Progreso del Usuario de desarrollo.

In the code:
- src/components/reader.tsx: `reachedEnd`, `atEnd` (se fija en el rAF de restauración), `markRead`, llamada al final de `save()`.
- src/app/api/series/[slug]/progress/route.ts: GET devuelve `read`.
- tests/progress.spec.ts: tests «llegar a la última Página bajando…», «el salto de restauración a la última Página…», «un Capítulo ya Leído…», «sin sesión… ni marca Leído».
