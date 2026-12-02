---
title: Un flujo que crea su propio registro no puede afirmar el id de la corrida en que se grabó
author: Richard
date: 2026-12-02
branch: design/theme-uber
cost: { minutes: 46, tokens: 14407926 }
id: l-3d541546
scope: repo
status: active
replaces: l-9a7a798b
src: agent
touches:
  - ".reticle/flows/manhwa-927de0d9/biblioteca-coleccion-anadir-quitar-borrar.json"
  - ".reticle/intent/biblioteca-coleccion-anadir-quitar-borra/intent.json"
  - src/components/collection-editor.tsx
---

## Decided
- Un flujo guardado que **crea** su propio estado (una Colección nueva desde la Biblioteca) no puede llevar el id de ese registro en sus predicados de red ni en sus anclas: cada replay crea otro id y el paso falla aunque la petición real responda bien. Los predicados se anclan por fragmento estable de ruta (`/series/`, `/api/collections/`) y el final afirma que el campo de nombre ya no está.
- El viaje crea su propio estado y **luego vuelve a la Biblioteca para entrar por la tarjeta**: crear → volver → abrir desde la tarjeta → añadir por buscador → quitar → borrar con diálogo → volver. Así cubre «abrir una Colección» del spec sin depender de una Colección previa en la base de quien reproduce.
- Cada botón repetido por fila lleva `data-testid` derivado de la identidad estable (`anadir-<slug>`, `quitar-<slug>`; el hueco usa el id porque una Serie retirada no ofrece slug). Anclar por rol+nombre («Añadir», «Quitar») es ambiguo con varias filas y el replay no puede elegir.
- El diálogo de borrado se afirma con el texto completo, recuento incluido («Se quitan sus 0 Series de la lista; las Series siguen en el Catálogo.»): afirmar solo la cola deja el recuento sin probar, que es justo lo que pide el spec.
- Al commitear evidencia de un drive se borran los flujos auto-guardados que eran subconjunto del viaje commiteado **y** sus intents (índice, registros inline por sujeto y el directorio `flow:` propio). También se descarta el intent de un `fill` cuyo `until` era un botón ya presente: salió `no-fault`, no probaba nada.

## Tried and ruled out
- Dejar el id grabado en `urlContains`: el replay llegó al paso de Añadir, la petición real respondió 204 y el veredicto salió `drift` porque el predicado buscaba el id de la corrida anterior.
- `reticle_record { action: "start" }` sin `sessionId`: se ata a la pestaña activa por defecto, no a la que se conduce; el `stop` devolvió `steps: []`. Con `sessionId` explícito sobre la pestaña conducida, los pasos sí quedaron.
- `reticle_flow_save_recorded`: es para la grabación **humana** de la barra; sobre un drive del agente responde «no human recording on this tab».
- Reproducir dos veces seguidas sin limpiar: la segunda creación choca con el nombre único por Usuario y responde 409. El flujo necesita arrancar sin ese nombre en la base.
- Anclar el clic por el `testid` de la fila o del resultado (`fila-…`, `resultado-…`): son `listitem`, no controles; el clic se despacha y no pasa nada (`action-had-no-effect`).
- Ancla `kind: "text"` en un paso: el esquema solo admite `testid | role | signal | component`; el replay aborta con `flow_parse_failed` antes de ejecutar nada. Para la tarjeta se usa `role: link` con nombre parcial (`*Colección de prueba 0 Series`) y `within: [listitem, list]`.

## Watch out
- Un veredicto `unknown`/`unverifiable` con «this tab is throttled and has not rendered» no es un fallo de la app: abrir otra pestaña en primer plano con `npx @reticlehq/server open <url>` y reproducir ahí. El mismo flujo pasó sin cambiar un paso.
- Paso 0 `reticle_navigate` con `timeoutMs: 120000` y expect sobre la primera ancla: es el patrón del resto de flujos y lo que sobrevive a la primera compilación del dev server.
- Antes de commitear, cruzar cada id del índice de intents contra las claves `intents` de todos los intent.json y contra los archivos de flujo: la lista de faltantes debe quedar vacía.

In the code:
- `.reticle/flows/manhwa-927de0d9/biblioteca-coleccion-anadir-quitar-borrar.json` (11 pasos, `startPath: /biblioteca`).
- `src/components/collection-editor.tsx`: `data-testid={\`anadir-${result.slug}\`}` y `data-testid={\`quitar-${row.unavailable ? row.id : row.slug}\`}`.
- Replay verde: runId `b7dc93e616ff18c6`, 11,8 s. Suite completa sobre el build nuevo: 166 passed.
- Limpieza previa al replay: `prisma.collection.deleteMany({ where: { name: 'Colección de prueba' } })` sobre la base de desarrollo.
- Cruce índice↔flujos↔registros: 74 entradas, 0 sin archivo.
- Commits b16d15e, 7da7dd3, 256046a y 38bf206 en design/theme-uber.
