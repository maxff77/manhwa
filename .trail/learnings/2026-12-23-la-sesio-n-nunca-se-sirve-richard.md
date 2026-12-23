---
title: "La sesión nunca se sirve desde la caché del service worker, porque una copia vieja borraba las Descargas"
author: Richard
date: 2026-12-23
branch: design/theme-uber
cost: { minutes: 72, tokens: 1977579 }
id: l-7c1fe7ea
scope: repo
status: active
src: agent
touches:
  - src/app/sw.ts
  - tests/progress-offline.spec.ts
  - tests/progress.spec.ts
  - tests/covers-proxy.spec.ts
  - src/app/page.tsx
---

## Decided
Las peticiones de autenticación van solo a la red. La regla por defecto guardaba la respuesta de sesión y, tras revocarla o caducar, devolvía la copia vieja: reescribía la fecha de caducidad local y el 401 purgaba Descargas que debían conservarse.

## Tried and ruled out
Tratar el fallo intermitente del 401 como descarga lenta o carga del servidor de imágenes: el registro de peticiones mostró una sesión válida después de borrarla en la base. Con la regla, 25 de 25 repeticiones pasan.

## Watch out
- El fallo de retomar la posición era del test: el píxel absoluto cambia cuando las Páginas de arriba cargan y cambian de alto; el offset dentro de la Página se conserva.
- El de portadas era la caché de la home: un test anterior con la misma huella del Catálogo dejaba su lista hasta 60 s.

In the code: src/app/sw.ts, tests/progress-offline.spec.ts, tests/progress.spec.ts, tests/covers-proxy.spec.ts, src/app/page.tsx.
