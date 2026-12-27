---
title: "Se cuentan lecturas sin mostrarlas y no habrá nota pública, porque sin tráfico las cifras salen vacías y los días sin contar no se recuperan"
author: Richard
date: 2026-12-26
branch: main
cost: { minutes: 28, tokens: 1695001 }
id: l-58dc50f0
scope: repo
status: active
src: agent
touches:
  - src/components/reader.tsx
  - prisma/schema.prisma
  - GLOSSARY.md
  - prisma/migrations/20261229000000_series_readings/migration.sql
  - "src/app/api/chapters/[chapterId]/readings/route.ts"
  - src/lib/readings.ts
  - tests/readings.spec.ts
  - tests/progress.spec.ts
---

## Decided
- Acordado con el usuario el 2026-12-26, aún sin implementar (tarea #92).
- Sin nota pública ni estrellas: con pocos votos el promedio engaña y ya hay reacciones; queda el me gustó / no me gustó privado para recomendar.
- Sin cifras de vistas visibles: sin tráfico transmiten que nadie usa la app.
- Sí se cuenta en silencio un total por Serie y por día, con y sin cuenta, desde antes de publicar.
- Cuenta solo si se baja más allá de la Página inicial; una vez por Capítulo, día (UTC) y dispositivo. Sin conexión no cuenta.
- #92 implementada. El aviso sale del evento de scroll, después de superar el umbral de lectura; el envío que hace el lector al salir o al ocultar la pestaña no cuenta lecturas.
- El umbral de lectura ahora se evalúa también sin sesión; la comprobación de sesión quedó después y solo frena el Progreso.
- Con la conexión de vuelta, seguir bajando en el mismo Capítulo sí cuenta: es leer con conexión.
- #92 ya implementada (sustituye al «aún sin implementar» de arriba). El lector intenta contar una sola vez por visita, al cruzar el umbral.

## Tried and ruled out
- Deduplicar por cuenta: obliga a guardar quién leyó y no frena a quien cierra sesión para inflar.
- Usar las vistas de Olympus: no están verificadas.
- Exigir en la prueba que bajar tras recuperar la red no sume: contradice la regla anterior; se comprueba con otro Capítulo que no quedó nada pendiente.
- Llamar al conteo en cada scroll tras el umbral: contaba lo leído sin conexión al volver la red y, con el almacenamiento lleno, enviaba un aviso por scroll.

## Watch out
- No hay protección contra trampas; resolverla antes de cualquier ranking público.

In the code:
- `src/components/reader.tsx`: `sendProgress` tiene el umbral de lectura (`startPage`); el conteo sigue la misma regla, también sin sesión.
- `prisma/schema.prisma`: falta la tabla de totales por Serie y día.
- La ruta es pública y sin límite de frecuencia; hay que protegerla antes de cualquier ranking.

- `src/components/reader.tsx`: `countReading` se llama en `onScroll` si `pastStart`; no en `flush` ni `onHide`.
- `src/lib/readings.ts`: `countReading`, marca por día en `localStorage`.
- `tests/readings.spec.ts`: casos del conteo.
- La prueba de retomar la Página y el offset exacto falló una vez en la suite completa y pasó 10 de 10 sola.

- `src/components/reader.tsx`: bandera `counted` junto a `pastStart`.
- `tests/progress.spec.ts`: «el mismo dispositivo retoma la Página y el offset exacto».
