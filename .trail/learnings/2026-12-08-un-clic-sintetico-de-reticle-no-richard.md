---
title: "Un clic sintetico de Reticle no cierra un Popover: el cierre se prueba con entrada real, no con el veredicto del driver"
author: Richard
date: 2026-12-08
branch: design/theme-uber
cost: { minutes: 58, tokens: 19149591 }
id: l-d5160ef5
scope: repo
status: active
src: agent
touches:
  - DESIGN.md
  - src/app/globals.css
  - "src/app/series/[slug]/page.tsx"
  - src/components/follow-button.tsx
  - src/components/collection-picker.tsx
---

## Decided
El clic y el Escape sinteticos de Reticle NO cierran un Popover de HeroUI/React Aria: sale "no" aunque con entrada real si cierre. Es limite del driver, no fallo de la app; el cierre de un overlay se prueba con Playwright sobre el build.

Los iconos de las acciones de la Serie son SVG en linea (stroke 1.75, viewBox 24) porque el repo no tiene libreria de iconos y anadir una por cuatro glifos no se justifica. El tamano lo pone una sola regla en globals.css, no clases por boton.

Los flujos que Reticle auto-guarda durante un drive de investigacion se borran antes de commitear, con sus intents y capsules, porque no son cobertura: cuatro de los siete esperaban que el panel de collection-picker desapareciera al pulsar su boton y quedaban rojos por defecto. No se anadio ninguno nuevo porque el viaje seguir/dejar de seguir ya estaba commiteado y volvio a dar yes.

## Tried and ruled out
- Sesion nueva con `npx @reticlehq/server open`: sigue "no", asi que no era la pestana en segundo plano.
- Culpar al icono: con los cambios en `git stash` el cierre seguia "no".
- Creer que todos los Popover fallan igual: Compartir, mismo patron sin tocar, abrio Y cerro -> "yes".
- Dejar los siete flujos drive-*: cinco llevaban pasos sin expect y no probaban nada.
- Guardar el flujo del control con el codigo en stash: su intent describe un arbol que ya no existe.
- Anclar un flujo al id de una Coleccion de la base de desarrollo: otro equipo no tiene esa fila y el replay falla con element_not_found.

## Watch out
- Un "no" de Reticle sobre el cierre de un overlay no prueba que la app este rota: repetir el gesto con entrada real antes de investigar el codigo. El 2026-12-06 ya se registro el mismo limite al marcar un Checkbox (el clic sintetico solo alcanza usePress).
- Al borrar un flujo hay que borrar tambien su directorio en .reticle/intent/ y sus entradas en el indice y en los intent.json por sujeto, porque si no el indice lista registros sin archivo. Cruzar indice contra flujos y claves: aqui 84 contra 84, cero faltantes.
- El feedback a Reticle no se envio (telemetria desactivada); quedo en disco.

In the code: src/app/globals.css (.serie-actions .button svg, 17,6 px = 16 x 1,1); src/app/series/[slug]/page.tsx:184; src/components/follow-button.tsx; src/components/collection-picker.tsx:102.
Prueba real del cierre: tests/collections.spec.ts:370 («Escape cierra y devuelve el foco al boton»). Corrido: npm run build:test && npx playwright test tests/collections.spec.ts -> 40 passed; follow + series -> 16 passed.
Limpieza: borrados 7 flujos drive-* en .reticle/flows/manhwa-927de0d9/, sus 7 directorios de intent y 5 capsules; indice e intent.json restaurados con git checkout.
Informe del defecto: .reticle/feedback/2026-12-08T18-31-31-894-bug.md
