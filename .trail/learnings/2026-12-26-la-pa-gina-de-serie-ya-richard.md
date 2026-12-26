---
title: La página de Serie ya no agrupa los Capítulos por mes ni va siempre en oscuro; qué sigue valiendo de la nota de noviembre
author: Richard
date: 2026-12-26
branch: design/serie-pestanas
cost: { minutes: 6, tokens: 149166 }
id: l-31816e06
scope: repo
status: active
replaces: l-27d5a7b4
src: agent
touches:
  - "src/app/series/[slug]/page.tsx"
  - src/components/chapter-browser.tsx
  - src/app/globals.css
  - DESIGN.md
  - tests/series.spec.ts
---

## Decided
El usuario cambió el 2026-12-25 lo que había elegido en noviembre, porque con 212 Capítulos en 44 meses llegar a uno o a los Comentarios era demasiado largo.
- Ya no vale: calendario por meses, cabecera siempre en oscuro y orden con enlaces que funcionan sin JS.
- Ahora: tramos por número, la página sigue el tema del Usuario, y el orden se cambia en el navegador sin recargar. Se guarda en la URL para que «atrás» desde el lector vuelva al mismo sitio.
- Sigue valiendo: lo seleccionado usa el acento, el color de la portada no pasa a los botones, «Nuevo» dura 7 días y sustituye a la fecha, y las fechas se formatean en el servidor para no romper la hidratación.

## Tried and ruled out
- El tono suave del acento de HeroUI para lo seleccionado: 1,3:1 en claro e invisible en oscuro. Sigue descartado.
- Casilla «Nuevo» a dos columnas: rompía la primera fila en móvil.

## Watch out
- trail check marcó el rediseño por parecido de palabras con esa nota; no recupera el tono suave. Lo que contradecía de verdad era el calendario.
- Las fechas de los tests de Serie van a mediodía UTC: a medianoche el día cambia según la zona del servidor.

In the code: tileDate y NEW_MS en src/app/series/[slug]/page.tsx, setParam en src/components/chapter-browser.tsx, .serie-pick y .serie-tab en src/app/globals.css, tests/series.spec.ts.
