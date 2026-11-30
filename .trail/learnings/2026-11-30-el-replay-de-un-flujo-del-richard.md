---
title: El replay de un flujo del lector solo pasa con la pestaña en primer plano; el build no lee los flujos
author: Richard
date: 2026-11-30
branch: design/theme-uber
cost: { minutes: 393, tokens: 48872051 }
id: l-95c87d23
scope: repo
status: active
src: agent
touches:
  - src/components/auth-form.tsx
  - tests/oauth-ui.spec.ts
  - ".reticle/flows/manhwa-927de0d9/cuenta-borrar-con-contrasena.json"
  - ".reticle/flows/manhwa-927de0d9/cuenta-enlace-caducado-ofrece-otro.json"
  - ".reticle/flows/manhwa-927de0d9/cuenta-recuperar-respuesta-neutra.json"
  - ".reticle/intent/cuenta-borrar-con-contrasena/intent.json"
  - ".reticle/intent/cuenta-enlace-caducado-ofrece-otro/intent.json"
  - ".reticle/intent/cuenta-recuperar-respuesta-neutra/intent.json"
  - src/app/(auth)/recuperar/page.tsx
  - src/app/(auth)/restablecer/page.tsx
---

## Decided
- Los seis intentos fallidos de `npm run build:test` y el paso verde posterior NO tienen relación causal con el flujo del lector que se editó entre medias. `build:test` solo exporta TEST_IMAGE_ORIGIN, BETTER_AUTH_SECRET y BETTER_AUTH_URL y corre `prisma generate && next build`; ningún paso del build lee `.reticle/flows/`. La correlación que vio el hook es coincidencia temporal: los fallos de build eran del árbol combinado mientras otra sesión editaba auth en paralelo.
- Lo que sí decide si el replay del flujo del lector pasa es el estado de la pestaña, no el contenido del flujo. Medido: con la pestaña throttled/hidden el veredicto es `unverifiable` («the page's connection to Reticle was replaced while step 0 was running») una y otra vez; tras `npx @reticlehq/server open <url> --navigate` sobre una pestaña nueva sin throttling, el mismo flujo pasó (verified:yes, 6,4 s) sin cambiar un paso.
- El paso de espera `reticle_navigate` con `expect` sobre `pagina-0` y `timeoutMs: 30000` se queda. Es el que usan los otros flujos del lector y el único que el replay respeta para esperar el manifiesto (~1,8 s en desarrollo).

## Tried and ruled out
- Quitar el paso `reticle_navigate` para que el replay no recargue el documento: el ancla `lector-volver-serie` no existe todavía tras la recarga de startPath y el replay para en «testid not found». El presupuesto de resolución del ancla es fijo (~1,2 s) y no se estira con timeoutMs del paso.
- Sustituirlo por un paso `reticle_assert { action: "wait" }` sobre `pagina-0`: tampoco espera; resuelve su ancla con el mismo presupuesto fijo y falla igual.
- Precargar la página a mano y confirmar que `pagina-0` existe antes del replay: el suite vuelve a cargar startPath de todos modos, así que la precarga no evita el fallo.
- `reticle_flow_replay` con `at: 1` (saltarse el navigate) sí pasa, pero un artefacto parcial no cuenta como cobertura para el gate.

## Watch out
- Antes de reproducir cualquier flujo, mirar `throttled` en `reticle_session { action: "list" }`. Una pestaña en segundo plano tiene timers y rAF limitados y produce `unverifiable`, no `fail`: no es un bug de la app ni del flujo.
- Un `unknown` repetido sobre el mismo flujo no se arregla editando el flujo. Refrescar la pestaña primero; editar el JSON sin esa comprobación invalida además su propia cobertura en el gate hasta volver a reproducirlo.

In the code:
- `.reticle/flows/manhwa-927de0d9/drive-en-el-lector-tocar-el-t-tulo-de-la-serie-en-la-b.json`: steps = [reticle_navigate (expect pagina-0, timeoutMs 30000), reticle_act lector-volver-serie, reticle_act link Catálogo], signalTimeoutMs 30000.
- `package.json:20` build:test — no toca `.reticle`.
- Refresco de pestaña: `npx @reticlehq/server open http://localhost:3001/series/el-dios-demonio/capitulo/1 --navigate`.
- Replay verde: runId 73252d4d952891a5.
