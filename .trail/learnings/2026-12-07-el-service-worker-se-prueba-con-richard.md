---
title: El service worker se prueba con Playwright offline; Reticle no puede apagar la red de una pagina que el SW responde
author: Richard
date: 2026-12-07
branch: design/theme-uber
cost: { minutes: 187, tokens: 98113000 }
id: l-5fd09f7c
scope: repo
status: active
src: agent
touches:
  - src/app/sw.ts
  - src/app/~offline/page.tsx
  - "src/app/serwist/[path]/route.ts"
  - public/icon.svg
  - public/manifest.webmanifest
  - next.config.ts
  - src/app/providers.tsx
  - src/app/layout.tsx
  - tests/pwa-offline.spec.ts
  - src/app/reticle-dev.tsx
---

## Decided
La carga sin conexión de la PWA (#32) se verifica con Playwright y `context.setOffline(true)` sobre el build de producción, en `tests/pwa-offline.spec.ts`. La suite completa bloquea los service workers por defecto (`serviceWorkers: "block"` en `playwright.config.ts`) y solo ese archivo los vuelve a permitir con `test.use({ serviceWorkers: "allow" })`.

El shell del lector es una página estática propia (`/~reader`) que el SW sirve como `navigateFallback` para cualquier `/series/<slug>/capitulo/<id>`. Por eso el Reader lee slug y externalId del `window.location.pathname`, no de props del servidor ni de `useParams`.

Un «conflicto» del chequeo de learnings es una coincidencia de palabras, no una decisión contradicha: se lee la línea señalada y se compara con lo que la learning descartó antes de cambiar código o guardar un reemplazo. Medido aquí: 8 conflictos acotando con `--base`, los 8 falsos — 4 en un archivo de otro trabajo sin commitear, 3 y 1 sobre líneas de comentario cuyas learnings hablan de otra cosa (botón de inicio, posición en IndexedDB, matcher de un proxy, segundo servidor de desarrollo).

## Tried and ruled out
- **Verificar el offline con Reticle**: `reticle_network_mock { abort: true }` responde `applied:true` pero la página sigue cargando (HTTP 200). Leído el paquete instalado: `dist/input/network-mock.js` usa `page.route('**/*') + route.abort('failed')`, y Playwright no intercepta lo que responde un service worker activo. No existe ninguna ruta CDP `Network.emulateNetworkConditions` ni `context.setOffline` en el paquete. El veredicto sale `verified:no` sobre una página que en realidad cargó bien: se lee como bug de la app cuando es un hueco de la herramienta. Reportado como feedback (guardado en `.reticle/feedback/`, no enviado: la telemetría está desactivada).
- **Dejar el SW activo en toda la suite**: el stale-while-revalidate de Serie y Biblioteca servía HTML de un test anterior. Medido: «Leído» persistía tras desmarcar, Deshacer no devolvía la fila a su posición, y el interruptor de compartir no mostraba el enlace. Los tres pasaban con el SW bloqueado.
- **`getRegistration()` como sondeo de si el navegador permite SW**: con `serviceWorkers: "block"` resuelve `undefined` igual que `register()`, así que no distingue. Y `SerwistProvider` lee después `registration.waiting` sobre undefined → error de página en cada test. El sondeo tiene que ser un `register()` real y montar el provider solo si devuelve registro.
- **Cachear el HTML emitido como revisión del shell**: leer `.next/server/app/~offline.html` desde el módulo del route handler da ENOENT — Next evalúa ese módulo ANTES de prerenderizar. La revisión sale del TSX.
- **`useParams` en el Reader**: al responder la URL del Capítulo con el HTML de `/~reader`, Next conserva los params de la página precacheada (vacíos), no los de la URL navegada. El enlace «Volver a la Serie» salía a `/series`.
- **Guardar una learning de reemplazo porque el hook de parada dice que el cambio va contra una learning**: el hook se dispara con el resultado del chequeo, no con un juicio sobre el código. Sin conflictos reales no hay nada que reemplazar, y un reemplazo borraría una decisión vigente para el siguiente agente.
- **Tratar el conteo de conflictos como veredicto**: el número solo dice cuántas líneas comparten palabras con una learning. El veredicto real sale de leer la línea y la cita.

## Watch out
- Serwist está fijado en 9.5.14 por `docs/specs/v1.md`; npm ofrece 9.6.0. Se instala con `--save-exact`.
- `defaultCache` de `@serwist/turbopack/worker` trae una regla NetworkFirst «cross-origin» que cachearía las portadas de Olympus, contra `image-pipeline.md` (hotlink directo, v1 no cachea imágenes). Se filtra y se sustituye por network-only para origen cruzado.
- El ancla `/biblioteca#descargas` de la página «Sin conexión» todavía no existe: la sección Descargas llega con #34.
- Verificar el SW exige un build de producción instrumentado (`RETICLE_DEV=1 npm run build`), porque el SW solo se registra en producción y `withReticle` se apaga con NODE_ENV=production. Ese build NO es el que se commitea: hay que reconstruir con `npm run build:test` antes de correr la suite final.

In the code:
- `src/app/sw.ts`, `src/app/serwist/[path]/route.ts`, `src/app/~reader/page.tsx`, `src/app/~offline/page.tsx`
- `src/components/service-worker.tsx` (sondeo con register real)
- `src/components/reader.tsx` (`useChapterParams` sobre el pathname)
- `playwright.config.ts` (`serviceWorkers: "block"`), `tests/pwa-offline.spec.ts` (5 tests)
- `trail check` (base por defecto del remoto) y `trail check --base <ref> --json` (archivo, línea y learning citada de cada hallazgo). Con `--base` también entran los archivos sin commitear de otro trabajo, así que sus conflictos no son del ticket: se comprueba con `git show --pretty=format: --name-only <commits>`.
- Si el diff pasa de 400 KB solo se revisa el primer tramo: un resultado limpio ahí no cubre el resto.
