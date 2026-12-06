---
title: Las Colecciones se ven como un mazo de una Serie por pantalla; la vista pública es la misma vitrina sin edición y editar es un modo
author: Richard
date: 2026-12-06
branch: design/theme-uber
cost: { minutes: 26, tokens: 354680 }
id: l-3acc7745
scope: repo
status: active
src: agent
touches:
  - ".impeccable/questions/coleccion-structure.json"
  - ".impeccable/mocks/decision/coleccion-mazo.html"
  - ".impeccable/mocks/decision/coleccion-pila.html"
  - ".impeccable/mocks/decision/coleccion-muro.html"
  - src/app/biblioteca/page.tsx
  - src/components/collection-editor.tsx
  - src/components/collection-picker.tsx
  - src/components/new-collection.tsx
  - DESIGN.md
---

## Decided
Elegido por el usuario el 2026-12-06 en el shape del rediseño de Colecciones (#44–#48), con el argumento «vendemos por lo visual»:
- Entran las cuatro superficies: tarjeta de Colección en la Biblioteca, página privada, vista compartida y el control «Colecciones» de la página de Serie.
- La vista compartida es un escaparate con invitación discreta al pie («Crea tus propias Colecciones en Suki»): es la única página que ve alguien que aún no usa Suki.
- La página privada se abre como vitrina, idéntica a la pública salvo la barra del dueño; «Editar» es un modo que muestra asas de arrastre, «Quitar», el buscador para añadir, renombrar y borrar.
- Estructura de la vitrina: «Una Serie por pantalla». Cada Serie es una tarjeta con su portada casi a ancho completo, pintada por su propia portada desenfocada, numerada «01 / 12» en el orden curado, y se pasa a la siguiente deslizando. Debajo, una tira de miniaturas hace de índice.

## Tried and ruled out
- «Pila de tomos» (portadas apiladas como objeto de la Colección) y «Muro de portadas» (rejilla a sangre con franja negra): presentadas en la misma ronda, no elegidas.
- «Siempre editable, más visual» y «Rejilla de portadas arrastrable» para la página privada: no elegidas.
- Mundos externos de la tirada (mapa de metro, muro de mando anime, balda, sedas, cuarto oscuro, algorave): descartados. Del metro se conserva numerar el orden y de las sedas, que el color de la portada pinte la tarjeta.

## Watch out
- Con 100 Series el mazo se recorre de una en una; la tira de miniaturas es el índice y no se puede quitar.
- Al pasar la edición a un modo, los tests y los flujos Reticle que usan asas, «Quitar» o el buscador necesitan entrar en modo edición primero.

In the code: boceto elegido en .impeccable/mocks/decision/coleccion-mazo.html; ronda en .impeccable/questions/coleccion-structure.json; seed:47da2ac607e7a3b1. Superficies: src/app/biblioteca/page.tsx, src/app/biblioteca/colecciones/[id]/page.tsx, src/app/compartida/[shareId]/page.tsx, src/components/collection-editor.tsx, src/components/collection-picker.tsx, src/components/new-collection.tsx.
