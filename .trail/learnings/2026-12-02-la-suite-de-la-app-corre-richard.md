---
title: "La suite de la app corre sobre el build, no sobre el código fuente: una ruta nueva da 404 hasta reconstruir"
author: Richard
date: 2026-12-02
branch: design/theme-uber
cost: { minutes: 337, tokens: 115635154 }
id: l-fc28e140
scope: repo
status: active
src: agent
touches:
  - "src/app/api/collections/[id]/route.ts"
  - "src/app/api/collections/[id]/series/[seriesId]/route.ts"
  - src/app/api/collections/route.ts
  - src/app/biblioteca/page.tsx
  - "src/app/series/[slug]/page.tsx"
  - src/components/collection-picker.tsx
  - src/components/new-collection.tsx
  - tests/collections.spec.ts
  - playwright.config.ts
  - package.json
---

## Decided
Los tests de Playwright de la app (`npm run test:e2e:only`, `npx playwright test tests/<x>.spec.ts`) arrancan `next start` sobre el build existente, no `next dev`. Un route handler nuevo responde **404** hasta que se corre `npm run build:test`. El ciclo rojo→verde de una API nueva es: escribir el test (rojo real por 404), escribir la ruta, `npm run build:test`, volver a correr el test.

Un cambio solo en `tests/` NO necesita rebuild: el arnés lee los specs desde disco en cada corrida. Por eso una corrida «pasó justo después de editar el spec» sin que el spec tuviera nada que ver: lo que la arregló fue el rebuild intermedio.
El formulario para nombrar una Colección desde la página de la Serie vive en un **Modal propio**, no dentro del Dropdown. El Dropdown solo lista y marca Colecciones; «Crear nueva…» abre el Modal.

La causa se midió, no se supuso: el `Menu` de React Aria envuelve **solo su propio nodo** en un `FocusScope` con contención, y además consume las teclas como typeahead. Un TextField hermano del menú (dentro del mismo popover) nunca recibe el foco: cada `focusin` rebota al menú. Metido dentro del menú entra la primera tecla y el resto se lo come el typeahead.
Cuando una consulta SQL cruda lleva el tipo de fila escrito en varias líneas dentro del genérico, hay que cerrar el genérico con su propio `>` en una línea aparte antes de abrir las comillas invertidas de la plantilla. Sin ese cierre, el compilador lee `<` como una comparación y la plantilla como un argumento: aparecen tres errores en cadena (operador inválido, plantilla no asignable al tipo de fila, y `.map` inexistente sobre un booleano) que no señalan la causa real.

In the code:
- `src/app/biblioteca/colecciones/[id]/page.tsx`, función `loadRows`: `prisma.$queryRaw<Array<{...}>>` seguido de la plantilla. La forma correcta es `...}>` newline `>\`` para que el genérico cierre antes de la plantilla.
- Comprobación: `npm run typecheck` (tsc --noEmit). Falló con TS2365/TS2345/TS2339 sobre esa línea; tras añadir el `>` de cierre pasó limpio.
Al terminar una sesión, los archivos que la herramienta de verificación escribe sola (flujos auto-guardados, intents, cápsulas) se revisan antes de commitear, no se añaden en bloque. Un flujo nuevo solo entra si es un viaje propio; si sus pasos son subconjunto de uno ya commiteado, se borra **junto con su intent y su entrada en el índice**. Los cambios que el daemon hace a archivos ya trackeados durante un replay (marcas de "cleanRuns", intents que pasan a "proved") se revierten al estado HEAD: son resultado de una corrida, no trabajo de este cambio.
Un aviso de consola de React (keys, hydration) solo puede reproducirse contra `next dev`. El arnés de Playwright sirve `next start` sobre el build de producción, donde React elimina esos avisos del bundle: un assert de consola ahí pasa siempre, con o sin el bug.

El bucle rojo se hizo apuntando Playwright al dev server ya abierto (:3001) con la sesión del Usuario de desarrollo, capturando `page.on("console")` y filtrando el texto exacto del aviso. Sin la key: rojo con el mensaje del Usuario. Con la key: verde.

## Tried and ruled out
- Sospechar del código de la ruta nueva cuando el test devuelve 404: el 404 lo da Next porque la ruta no está en el manifiesto del build, no porque el handler esté mal.
- Correr `npx playwright test` esperando que compile lo nuevo: `webServer.command` es `npm run start -- -p 3100`, que sirve `.next` tal cual está.
- `TextField` hermano del `Dropdown.Menu` dentro de `Dropdown.Popover`: el foco vuelve al menú en cada clic; el campo queda vacío siempre.
- Mover el form DENTRO del `div[role=menu]` en vivo: entra solo la primera letra («I» de «Isekai»); el typeahead se traga el resto.
- Sacar el form al `body`: el nodo existe pero el Overlay del menú sigue conteniendo el foco; el clic al input nunca aterriza (timeout).
- `Dropdown.Section selectionMode="multiple"` para separar la acción «Crear nueva…» de las casillas: cualquier `MenuItem` sigue siendo seleccionable y cerraba el popover; por eso «Crear nueva…» es un Button normal fuera del Menu.
- `fill()` de Playwright como prueba: **no reproduce el bug**. Escribe por valor y salta el teclado real. Solo `keyboard.type()` dispara keydown y expone el fallo.
- Sospechar del tipo de fila o del `return rows.map(...)`: los tres errores eran consecuencia del genérico sin cerrar, no del tipo ni del mapeo.
- Commitear el índice de intents tal como lo dejó el daemon: metía una entrada cuyo flujo no estaba en el repo y cuyo registro tampoco. Verificado cruzando índice ↔ archivos de flujo ↔ registros: 1 entrada huérfana antes, 0 después.
- Borrar solo el flujo redundante y dejar su intent: quedan registros huérfanos en tres sitios (archivo de flujo, directorio de intent, índice). Ya estaba descartado en un aprendizaje previo; se repite el criterio.
- Añadir todos los archivos sin trackear de golpe: dos cápsulas y dos archivos de otra herramienta no pertenecen a este cambio y se quedan fuera.
- Assert de consola dentro de `tests/collections.spec.ts`: tautológico. Verificado con grep: 0 ocurrencias de `unique "key" prop` en `react-dom-client.production.js`, 1 en el de desarrollo.
- Un segundo `next dev` con su propio config y base de test: Next 16 lo rechaza («Another next dev server is already running») por el lock en `.next/dev/lock`, que guarda pid/puerto del server activo. No hay flag para permitirlo; la guía de Next para agentes dice continuar con el server existente.
- Dejar el spec de consola en `tests/` sin arnés que lo corra: la suite normal lo recogería (`testIgnore` solo excluye contract/smoke/ingest) y pasaría en verde falso.
- Buscar la key como prop en el chunk servido (`key: row.id`): no aparece. El compilador la pasa como tercer argumento de `jsxDEV` (`}, row.id, true, {`). Buscarla como prop lleva a creer que el fix no se aplicó.

## Watch out
- El mismo criterio aplica a componentes cliente nuevos y a modelos Prisma nuevos: sin rebuild (o sin reiniciar un `next dev` ya abierto) el bundle viejo sigue sirviéndose.
- En el arnés, `SOURCE_ADAPTER=fake` lo fija `playwright.config.ts`; la base de desarrollo va con `olympus`. Un 404 del lector en desarrollo suele ser ese desajuste, no un bug.

In the code:
- `playwright.config.ts`: `webServer.command = "npm run start -- -p 3100"`, `reuseExistingServer: false`.
- `package.json`: `build:test` = `TEST_IMAGE_ORIGIN=... BETTER_AUTH_SECRET=... BETTER_AUTH_URL=http://127.0.0.1:3100 npm run build`; `test:e2e` = `npm run build:test && playwright test`; `test:e2e:only` = `playwright test` (sin build).
- Reproducción: crear `src/app/api/collections/route.ts`, correr `npx playwright test tests/collections.spec.ts` → 404; `npm run build:test` y repetir → 201.
- Cualquier futuro campo de texto dentro de un Dropdown/Menu va a fallar igual: ListBox también usa FocusScope. Usar Modal o Popover con Dialog propio.
- Un test que usa `fill()` sobre un campo dentro de un overlay da verde aunque una persona no pueda escribir. Para campos en overlays, el test debe teclear.

- `src/components/collection-picker.tsx`: el form está en `Modal.Backdrop isOpen={creating}`; el botón submit lleva `form="create-collection-form"` porque vive en `Modal.Footer`, fuera del `<form>`.
- `tests/collections.spec.ts` («el Dropdown de la página de Serie crea una Colección…»): `campo.click()` + `page.keyboard.type("Isekai", { delay: 20 })` + `expect(campo).toHaveValue("Isekai")`.
- Reproducción: con el form inline, ese test falla con `Received: ""`; con el Modal pasa. Suite completa: 160 passed.
- El mismo patrón aplica a cualquier consulta cruda con tipo multilinea. Con el tipo en una sola línea el problema no aparece, porque `>>` cierra solo.
- El índice puede traer una entrada huérfana **desde HEAD**, no solo de la sesión actual: hay que cruzarlo contra `git ls-files`, no contra el árbol de trabajo.
- Comprobar si un flujo es subconjunto comparando (acción, ancla) contra el viaje commiteado, no por el nombre: los nombres auto-generados no dicen nada.

- `.reticle/intent/index.json` (clave `entries`), `.reticle/flows/<projectId>/*.json`, `.reticle/intent/<subject>/intent.json`.
- Cruce: para cada entrada con id `flow:<nombre>`, debe existir el archivo de flujo trackeado y el `intent.json` de su `subject`. Resultado final: 65 entradas, 0 sin archivo, 0 sin registro.
- Revertir residuos de replay: `git checkout HEAD -- <archivos de .reticle modificados>`.
- El `id` de un item de React Aria Collections NO sustituye la `key` de React: son cosas distintas y hacen falta las dos.
- Cualquier futuro aviso de consola (hydration, keys, act) necesita el mismo camino: dev server, no el arnés de producción.

- `src/components/collection-picker.tsx:110`: `<Dropdown.Item key={row.id} id={row.id} ...>` dentro de `rows.map`.
- Repro: config de Playwright con `use.baseURL: http://localhost:3001` y `storageState` con la cookie de sesión firmada; `page.on("console")` + filtro `unique "key" prop`.
- Lock del dev server: `.next/dev/lock` → `{"pid":...,"port":3001,...}`.
