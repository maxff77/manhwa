---
title: La tarjeta de Serie enseña la portada entera con una sombra de su color; teñir el panel con la portada se probó y no gustó
author: Richard
date: 2026-12-26
branch: main
cost: { minutes: 1, tokens: 12220 }
id: l-c460588f
scope: repo
status: active
replaces: l-60808e13
src: agent
touches:
  - src/components/cover-card.tsx
  - DESIGN.md
---

## Decided
La portada va entera, sin caja ni nada encima, y proyecta una sombra con sus propios colores; título, Capítulo y tipo van debajo, sobre la página. Sale de la crítica que el usuario pidió el 2026-12-25 después de ver el diseño anterior puesto. Falta que confirme este.
La caja es 7:12 porque 106 de 115 portadas medidas tienen esa proporción; a 2:3 se perdía un 13 % del dibujo, casi siempre parte del título.
In the code: src/components/cover-card.tsx, DESIGN.md «Cover card».

## Tried and ruled out
- Fundir la portada en un panel teñido con su color: el usuario lo eligió en un boceto de seis tarjetas y, puesto en la página, no le gustó. Con 50 tarjetas parecía un muro de bloques oscuros, el velo dejaba casi todo marrón o negro y el fundido borraba el título dibujado.
- Panel blanco con separador y cuatro líneas de texto: genérico, descartado el mismo día.
- «El número manda» y «Ficha horizontal»: bocetos no elegidos.

## Watch out
- Juzgar una tarjeta en la página completa, no en una fila de muestra: los fallos solo se veían con muchas juntas.
- La barra de avance va la última en el DOM aunque se vea pegada a la portada; si pasa delante, el enlace se anuncia empezando por la Página.
- La sombra queda detrás del texto: subir su opacidad exige medir el contraste otra vez (mínimo actual 4,75:1).
- El mazo de Colecciones sigue en 2:3 y recorta esas mismas portadas.
