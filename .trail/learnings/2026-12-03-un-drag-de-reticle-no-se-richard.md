---
title: "Un drag de Reticle no se puede guardar como flujo reproducible: el destino solo vive en la sesion"
author: Richard
date: 2026-12-03
branch: design/theme-uber
cost: { minutes: 275, tokens: 46533462 }
id: l-137482c9
scope: repo
status: active
src: agent
touches:
  - package-lock.json
  - package.json
  - "src/app/api/collections/[id]/route.ts"
  - src/components/collection-editor.tsx
  - tests/collections.spec.ts
  - GLOSSARY.md
---

Un drag de Reticle no se puede guardar como flujo reproducible: el destino solo vive en la sesion

## Decided
El arrastre de #47 quedo probado en la app corriendo: `reticle_act_and_wait` con `action: "drag"` y `args.toRef` apuntando al asa de otra fila dio `verified: "yes"` sobre PATCH 200, y con `durable: true` el orden sobrevivio a recargar. Ese veredicto es real y basta para dar el cambio por verificado.

Lo que NO se pudo es dejar un flujo guardado que lo reproduzca. El replay resuelve el ancla del paso (`anchor`) contra el DOM vivo, pero pasa `args` tal cual: `args.toRef` de un drag se resuelve solo contra el registro de refs de la sesion (`refs.resolve`), que muere con el documento. Un `toRef` guardado como testid falla siempre con «drag target ... did not resolve to an element».

Por eso el flujo auto-guardado del reorden se borro junto con su intent y su entrada en el indice, en vez de commitearse roto. La cobertura del orden queda en los tests de navegador de Playwright (raton, teclado, persistencia y reversion con aviso).

In the code:
- `node_modules/@reticlehq/browser/dist/actions/actions.js`, rama `ActionType.DRAG`: `refs.resolve(toRef)`; sin fallback a selector ni a testid.
- `~/.npm/_npx/*/node_modules/@reticlehq/server/dist/flows/replay.js`, `replayActionArgs`: solo reescribe `confirmDangerous` y el fill redactado; `toRef` pasa intacto.
- Comprobacion: `reticle_verify { action: "flows", names: ["drive-a-signed-in-usuario-reorders-the-series-of-a-col"] }` -> fail con «drag target ... did not resolve», tanto con paso simple como dentro de `reticle_act_sequence`.

## Tried and ruled out
- `args.to` con fracciones fuera de 0..1 para alcanzar otra fila: `boxFractionFromArgs` las recorta a 0..1, asi que el drag aterriza dentro de la propia caja y no dispara PATCH.
- Guardar el destino como testid en `args.toRef`: el replay no lo traduce a un ref vivo.
- Envolver el drag en `reticle_act_sequence` con sub-anclas por testid: cada sub-paso resuelve SU ancla, pero `args.toRef` sigue pasando literal; mismo fallo.
- Un paso `reticle_navigate` inicial para llegar a la pagina: no cambia nada del destino del drag.
- Anclar el destino con `expect` de elemento: `assertStepExpect` descarta `element.testid` porque ya lo afirma el runner; no sirve como ancla de destino.

## Watch out
- Un `press` con `key: "Space"` sobre el asa tampoco activa el KeyboardSensor desde Reticle: el evento sintetico no llega como activador. El camino de teclado solo se pudo probar con Playwright.
- La region live de dnd-kit es visualmente oculta (caja 1x1 en -1,-1): un predicado `text` nunca la encuentra aunque el anuncio exista.
- Reportado como gap a Reticle; con la telemetria apagada el informe queda en `.reticle/feedback/` en vez de enviarse.
