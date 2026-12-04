---
title: "El nombre accesible de un ancla Reticle se compara exacto: el asterisco inicial no es comodín"
author: Richard
date: 2026-12-04
branch: design/theme-uber
cost: { minutes: 503, tokens: 94035304 }
id: l-ccdf89b5
scope: repo
status: active
src: agent
touches:
  - ".reticle/flows/manhwa-927de0d9/biblioteca-coleccion-anadir-quitar-borrar.json"
  - ".reticle/intent/biblioteca-coleccion-anadir-quitar-borra/intent.json"
  - ".reticle/flows/manhwa-927de0d9/coleccion-compartir-activar-desactivar-rotar.json"
  - ".reticle/intent/biblioteca/intent.json"
  - ".reticle/intent/coleccion-compartir-activar-desactivar-r/intent.json"
  - ".reticle/intent/index.json"
  - ".reticle/intent/unsorted/intent.json"
  - src/components/collection-editor.tsx
---

## Decided
- Un ancla `kind: "role"` con `name` se resuelve por comparación EXACTA del nombre accesible (`queryByRoleAndName` → `exactVisibleText` en el SDK). Un `*` inicial NO es comodín: deja el ancla sin coincidencia, el replay cae al fallback `within` y, si ese contenedor tiene varios controles del mismo rol, responde `anchor_ambiguous`. El arreglo es escribir el nombre completo tal como lo calcula el navegador («Colección de prueba 0 Series»), no acortarlo.
- Los pasos que dependen de una petición (buscar, Añadir, Quitar) llevan `timeoutMs: 30000`. Con el presupuesto por defecto el POST de Añadir seguía `pending` a los ~1,8 s y el expect de la fila fallaba aunque la Serie sí se había añadido: verificado en la base y en la página antes de tocar nada.
- El testid de un interruptor HeroUI va en el `Switch`, no en un `span` interior: con el testid dentro, Reticle resolvía el wrapper no interactivo y el clic se despachaba sin efecto (`action-had-no-effect`).

## Tried and ruled out
- `reticle_lease { action: "acquire" }` para verificar una página pública sin sesión: en este Next 16 siempre responde `ready:false / sdk_never_dialled`, aunque la pestaña del propio Chrome conecta bien. Comprobado que el chunk servido lleva la URL del daemon y el token exactos, que la CSP permite `connect-src ws:`, y que `ReticleDev` está montado en desarrollo. Se reportó como gap; mientras tanto la vista anónima se afirma con `verify --expect` sobre la pestaña visible y con Playwright en contexto limpio.
- Copiar al portapapeles desde una pestaña en segundo plano: `writeText` rechaza con «Document is not focused». Activar Chrome con AppleScript no basta si la pestaña no es la activa de la ventana en primer plano; hay que seleccionar esa pestaña. El handler ahora captura el rechazo y ofrece copiar a mano, en vez de dejar una promesa sin capturar.
- Leer `window.location.origin` durante el render de un componente cliente: rompe el SSR de una Colección ya compartida (500). El origen se fija en un `useEffect` al montar.

## Watch out
- Un `next dev` abierto antes de añadir un campo Prisma sigue con el cliente viejo: la ruta nueva responde 500 con «Unknown argument `shareId`». Reiniciar el dev server, no sospechar del código.
- Antes de reproducir el flujo de compartir hay que dejar la Colección privada (`shareId: null`): el flujo empieza con el interruptor apagado y termina encendido.
In the code:
- `.reticle/flows/manhwa-927de0d9/biblioteca-coleccion-anadir-quitar-borrar.json`: paso 5 con nombre exacto y sin `within`; pasos 6–8 con `timeoutMs: 30000`. Replay verde runId `8f9e8c6ef408b182`.
- `.reticle/flows/manhwa-927de0d9/coleccion-compartir-activar-desactivar-rotar.json`: encender, apagar, encender; cada paso afirma PATCH 200 y presencia/ausencia de `enlace-compartido`. Replay verde runId `799adb897fdba69d`.
- `src/components/collection-editor.tsx`: `data-testid="interruptor-compartir"` en el `Switch`; origen en `useEffect`; `copyLink` con try/catch.
- `npx @reticlehq/server gate --since HEAD~2` en verde: 2 flujos afectados, 0 sin cubrir.
