---
title: "En el rediseño de la página de Serie se quitan los meses, los Comentarios quedan a un toque y el color de la portada llega a toda la página"
author: Richard
date: 2026-12-26
branch: main
cost: { minutes: 10, tokens: 177483 }
id: l-e024cd08
scope: repo
status: active
src: agent
touches:
  - src/components/comment-thread.tsx
  - src/lib/notifications.ts
  - tests/series.spec.ts
---

## Decided
Respuestas del usuario del 2026-12-25. Aún sin programar: falta que elija la estructura (todo seguido, pestañas o panel) y confirme el plan.
- Los Capítulos dejan de agruparse por mes: van por número, en tramos, con un campo para ir directo a uno. La fecha sigue en cada Capítulo. Cambia el calendario que el propio usuario eligió en noviembre.
- Motivo medido en una Serie de 212 Capítulos y 44 meses: los Comentarios empezaban a 9,3 pantallas en móvil y 7,2 en escritorio.
- Los Comentarios tienen un acceso siempre visible con su número; los Capítulos siguen siendo lo principal.
- El color de la portada tiñe toda la página; los botones siguen en blanco y negro.

## Tried and ruled out
- Meses plegados: conservan el ritmo de publicación, pero para llegar a un Capítulo hay que saber en qué mes salió.
- Un Comentario destacado en la primera pantalla: solo 2 Series tienen Comentarios en la base de desarrollo y el resto enseñaría un hueco.
- Capítulos y Comentarios lado a lado en escritorio: el usuario prefirió que manden los Capítulos.
- Llevar el color de la portada a los botones: rompe la regla monocroma de la app.

## Watch out
- Las portadas de Olympus son pequeñas (14 de 14 medidas, 230 px de ancho): más grandes se ven borrosas.
- El botón principal dice siempre «Empezar a leer» aunque haya Progreso; la página ya lo consulta, pero solo lo usa para los atajos de descarga.
- Los avisos enlazan a un Comentario concreto de la Serie: si los Comentarios quedan ocultos tras una pestaña o un panel, ese enlace tiene que abrirlos.

In the code: src/app/series/[slug]/page.tsx (calendar, SortToggle, progress), src/components/comment-thread.tsx (hash #comentario-<id> y #comentarios), src/lib/notifications.ts, tests/series.spec.ts (comprueba los meses). Bocetos en .impeccable/mocks/decision/serie-{seguido,pestanas,panel}.html.
