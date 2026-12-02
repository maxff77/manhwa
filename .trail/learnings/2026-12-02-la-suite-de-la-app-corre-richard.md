---
title: "La suite de la app corre sobre el build, no sobre el código fuente: una ruta nueva da 404 hasta reconstruir"
author: Richard
date: 2026-12-02
branch: design/theme-uber
cost: { minutes: 251, tokens: 60716371 }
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

## Tried and ruled out
- Sospechar del código de la ruta nueva cuando el test devuelve 404: el 404 lo da Next porque la ruta no está en el manifiesto del build, no porque el handler esté mal.
- Correr `npx playwright test` esperando que compile lo nuevo: `webServer.command` es `npm run start -- -p 3100`, que sirve `.next` tal cual está.
- `TextField` hermano del `Dropdown.Menu` dentro de `Dropdown.Popover`: el foco vuelve al menú en cada clic; el campo queda vacío siempre.
- Mover el form DENTRO del `div[role=menu]` en vivo: entra solo la primera letra («I» de «Isekai»); el typeahead se traga el resto.
- Sacar el form al `body`: el nodo existe pero el Overlay del menú sigue conteniendo el foco; el clic al input nunca aterriza (timeout).
- `Dropdown.Section selectionMode="multiple"` para separar la acción «Crear nueva…» de las casillas: cualquier `MenuItem` sigue siendo seleccionable y cerraba el popover; por eso «Crear nueva…» es un Button normal fuera del Menu.
- `fill()` de Playwright como prueba: **no reproduce el bug**. Escribe por valor y salta el teclado real. Solo `keyboard.type()` dispara keydown y expone el fallo.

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
