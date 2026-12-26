---
title: "La página de Serie es una pantalla con tres pestañas fijas: Capítulos por tramos, Comentarios y Ficha"
author: Richard
date: 2026-12-26
branch: main
cost: { minutes: 1, tokens: 9611 }
id: l-a66146d7
scope: repo
status: active
replaces: l-e024cd08
src: agent
touches:
  - "src/app/series/[slug]/page.tsx"
  - src/app/globals.css
  - tests/series.spec.ts
---

## Decided
Elegido y confirmado por el usuario el 2026-12-25, tras ver tres bocetos (todo seguido, pestañas, panel).
- Tres pestañas siempre a la vista, porque bajar hasta los Comentarios era lo que le molestaba: empezaban a 9,3 pantallas en móvil y 7,2 en escritorio en una Serie de 212 Capítulos. Ahora están a un toque.
- Los Capítulos van por número en tramos de 50 con un campo para ir a uno; se quitan los meses que él mismo eligió en noviembre. La fecha sigue en cada Capítulo.
- El color de la portada tiñe toda la página y los botones siguen en blanco y negro. La página sigue el tema claro u oscuro de cada Usuario.
- En móvil la sinopsis solo sale a quien no ha empezado la Serie: a los demás les acerca los Capítulos.
- El botón principal usa la misma regla que «Continúa leyendo» de la home.

## Tried and ruled out
- Página larga con accesos directos y panel lateral de Comentarios: el usuario prefirió pestañas.
- Meses plegados: para llegar a un Capítulo hay que saber en qué mes salió.
- Color de la portada en los botones: rompe la regla monocroma de la app.
- Dejar el velo que apagaba las casillas al seleccionar: sobre superficies translúcidas dejaba los números sin contraste y el menú se veía detrás del recuadro. Ahora el menú se oculta y lo elegido lleva borde.

## Watch out
- Si las Reacciones llegan mientras la pestaña sube, Chrome compensa su altura y tapa el título (medido: 82 px). Por eso esa sección no usa el anclaje de scroll del navegador.
- Un test que abra la Serie para usar los Comentarios tiene que entrar con #comentarios.
- El brillo de la portada y el velo van juntos: con una portada blanca en oscuro el texto más justo queda en 5,2:1. Medir otra vez antes de tocar uno.
- El número de la pestaña Comentarios sale del servidor: no sube al publicar hasta recargar.
- Los recorridos de Reticle guardados que comentan en una Serie empiezan sin abrir la pestaña y hay que regrabarlos.

In the code: src/components/series-tabs.tsx (open, tabOf, hash), src/components/chapter-browser.tsx, src/lib/tramos.ts (tramosOf), .serie* en src/app/globals.css, tests/series.spec.ts y tests/tramos.spec.ts.
