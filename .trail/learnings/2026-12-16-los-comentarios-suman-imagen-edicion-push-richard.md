---
title: "Los comentarios suman imagen, edicion, push opcional y reacciones con emojis, con la moderacion antes de las imagenes"
author: Richard
date: 2026-12-16
branch: design/theme-uber
cost: { minutes: 3, tokens: 586926 }
id: l-4c7a118d
scope: repo
status: active
replaces: l-57897a58
src: agent
touches:
  - GLOSSARY.md
  - docs/specs/comments.md
---

## Decided
El usuario amplio el 2026-12-15 la decision del 16 de noviembre (comentarios propios, no widget externo):
- Entran una imagen por Comentario, edicion de 15 minutos y push opcional de Respuestas y Menciones.
- Las reacciones con emojis sustituyen al Me gusta, y tambien van sobre la Serie y el Capitulo. Sin negativas, para que no sirvan para acosar.
- El Hilo sale desde el primer ticket en la Serie y al final del Capitulo.
- La moderacion va antes que las imagenes: mas alcance sin moderacion es mas riesgo.
In the code: docs/specs/comments.md y GLOSSARY.md (commits 5fcae33 y acf9e5f); issue #64 y sus sub-issues #70 a #83. #65 a #69 se cerraron como sustituidos.

## Tried and ruled out
- Cinco cortes grandes: no cabian cada uno en una sesion de agente; se partieron en 14.

## Watch out
- El cuerpo de #64 es anterior a las reacciones: manda la spec.
