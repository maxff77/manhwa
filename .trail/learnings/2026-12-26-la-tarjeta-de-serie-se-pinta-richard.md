---
title: "La tarjeta de Serie se pinta con los colores de su propia portada, elegida por el usuario entre tres bocetos"
author: Richard
date: 2026-12-26
branch: main
cost: { minutes: 9, tokens: 277416 }
id: l-60808e13
scope: repo
status: active
src: agent
touches:
  - src/components/cover-card.tsx
  - DESIGN.md
---

## Decided
El usuario pidió un diseño «mucho mejor» de la tarjeta porque el panel blanco con cuatro líneas de texto se veía genérico. El 2026-12-25 eligió, entre tres bocetos con Series reales, el que funde la portada hacia abajo y tiñe con sus colores la zona del texto. Va igual en el Catálogo, «Continúa leyendo» y Seguimientos, y usa el mismo lenguaje que el mazo de Colecciones.
In the code: src/components/cover-card.tsx (la misma imagen dos veces: nítida con máscara y en espejo con desenfoque, bajo un velo), DESIGN.md «Cover card».

## Tried and ruled out
- «El número manda» (portada sola y número de Capítulo muy grande) y «Ficha horizontal» (portada a la izquierda, datos a la derecha): no elegidas.
- Texto encima de la portada: no se propuso porque muchas portadas traen su título dibujado en el tercio inferior y chocaría.
- Capítulo y fecha en una sola línea en tarjetas estrechas: no caben con fechas como «15 mar 2025»; por debajo de 13rem van en dos líneas.
- Equilibrar las líneas del título: con el corte a dos líneas enseñaba menos palabras.

## Watch out
- El velo es lo que garantiza el contraste. Con una portada blanca pura el mínimo medido es 5,2:1; aclararlo exige medir otra vez.
- El tema oscuro se fuerza en el panel interior y no en el enlace: en el enlace, el anillo de foco saldría blanco sobre la página clara.
