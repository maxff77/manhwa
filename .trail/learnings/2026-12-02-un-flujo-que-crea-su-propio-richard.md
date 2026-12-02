---
title: Un flujo que crea su propio registro no puede afirmar el id de la corrida en que se grabó
author: Richard
date: 2026-12-02
branch: design/theme-uber
cost: { minutes: 85, tokens: 17860178 }
id: l-9a7a798b
scope: repo
status: active
src: agent
touches:
  - ".reticle/flows/manhwa-927de0d9/biblioteca-coleccion-anadir-quitar-borrar.json"
  - ".reticle/intent/api/intent.json"
  - ".reticle/intent/biblioteca-coleccion-anadir-quitar-borra/intent.json"
  - ".reticle/intent/biblioteca/intent.json"
  - ".reticle/intent/index.json"
---

## Decided
- Un flujo guardado que **crea** su propio estado (aquí, una Colección nueva desde la Biblioteca) no puede llevar el id de ese registro en sus predicados de red ni en sus anclas: cada replay crea otro id y el paso falla aunque la petición real responda bien. Los predicados se anclan por fragmento estable de la ruta (`/series/`, `/api/collections/`) y el final afirma que el campo de nombre ya no está, en vez de buscar la tarjeta de un id concreto.
- El viaje commiteado es el que crea su propio estado de principio a fin: crear → entrar → añadir por buscador → quitar → borrar con diálogo → volver a la Biblioteca. Así no depende de que exista una Colección concreta en la base de quien lo reproduce.
- Al commitear evidencia de un drive se borran los flujos auto-guardados que eran subconjunto del viaje commiteado **y** sus intents (índice, registros inline por sujeto y el directorio `flow:` propio). También se descarta el intent de un `fill` cuyo `until` era un botón ya presente: salió `no-fault`, no probaba nada.

## Tried and ruled out
- Dejar el id grabado en `urlContains`: el replay llegó al paso de Añadir, la petición real respondió 204 y el veredicto salió `drift` porque el predicado buscaba el id de la corrida anterior.
- `reticle_record { action: "start" }` sin `sessionId`: se ata a la pestaña activa por defecto, no a la que se conduce; el `stop` devolvió `steps: []` y aviso de que la grabación cruzó una carga completa de página. Con `sessionId` explícito sobre la pestaña conducida, los 8 pasos sí quedaron.
- `reticle_flow_save_recorded`: es para la grabación **humana** de la barra de herramientas; sobre un drive del agente responde «no human recording on this tab».
- Reproducir el flujo dos veces seguidas sin limpiar: la segunda creación choca con el nombre único por Usuario y responde 409; el paso de crear falla con `expect_element_not_found`. El flujo necesita arrancar sin ese nombre en la base.
- Anclar el clic por el `testid` de la fila o del resultado (`fila-…`, `resultado-…`): son `listitem`, no controles; el clic se despacha y no pasa nada (`action-had-no-effect`). Hay que apuntar al botón dentro, con `scope` sobre la fila para desambiguar cuando hay varios «Quitar».

## Watch out
- Un veredicto `unknown` con «this tab is throttled and has not rendered» no es un fallo de la app: abrir otra pestaña en primer plano con `npx @reticlehq/server open <url>` y conducir ahí.
- Antes de commitear, cruzar cada id del índice de intents contra las claves `intents` de todos los intent.json y contra los archivos de flujo: la lista de faltantes debe quedar vacía.
- Este flujo aún tiene dos huecos señalados en la revisión: no lleva paso 0 `reticle_navigate` con timeout ancho (el patrón del resto de flujos), y sustituye «abrir una Colección existente desde su tarjeta» por crearla. Queda pendiente.

In the code:
- `.reticle/flows/manhwa-927de0d9/biblioteca-coleccion-anadir-quitar-borrar.json` (8 pasos, `startPath: /biblioteca`).
- Replay verde: runId `012441981d18f67a`, 8,3 s.
- Limpieza previa al replay: `prisma.collection.deleteMany({ where: { name: 'Colección de prueba' } })` sobre la base de desarrollo.
- Cruce índice↔flujos↔registros: 74 entradas, 0 sin archivo.
- Commit b16d15e en design/theme-uber.
