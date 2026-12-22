---
title: El Progreso sin conexión se encola por Serie y un 401 solo purga las Descargas si la sesión local sigue vigente por fecha
author: Richard
date: 2026-12-14
branch: design/theme-uber
cost: { minutes: 10, tokens: 0 }
id: l-a5afd1ba
scope: repo
status: active
src: agent
touches:
  - tests/progress-offline.spec.ts
  - src/lib/progress-queue.ts
  - src/components/preload.tsx
  - src/components/reader.tsx
  - src/components/account-settings.tsx
  - docs/specs/offline-pwa.md
  - GLOSSARY.md
  - "src/app/api/series/[slug]/progress/route.ts"
  - src/lib/downloads.ts
  - src/lib/session.ts
---

## Decided
- La cola de Progreso (#36) guarda una sola entrada por Serie, la última posición leída: la nueva pisa a la anterior. El servidor ya hacía última escritura gana con el upsert, así que no se tocó.
- Solo se encola cuando el PUT falla por red (la promesa rechaza). Un 401 o un 5xx del servidor no pasan por ese catch y no se encolan.
- Para distinguir sesión revocada de caducada, el cliente guarda el `expiresAt` de la sesión en localStorage al arrancar (leído de /api/auth/get-session). Un 401 con esa fecha en el futuro purga Descargas y cola; con la fecha pasada conserva las Descargas y la cola. En ambos casos manda a /entrar.
- Tras el vaciado se borra la entrada solo si nadie la reescribió mientras se enviaba (comparando su marca de tiempo).
- Cerrar sesión explícitamente purga la cola junto con las Descargas.

## Tried and ruled out
- Redirigir a /entrar en cada 401 sin más: la cola se conserva con sesión caducada, así que cada carga de /entrar la volvía a vaciar, recibía otro 401 y navegaba otra vez. Hacía fallar a veces el test de sesión caducada con "Execution context was destroyed". Se arregló no redirigiendo si ya se está en /entrar.

## Watch out
- Pendiente: si otra cuenta inicia sesión en el mismo dispositivo con la cola llena, se enviaría con la sesión nueva. No se probó ni se resolvió.
- Reticle no verificó el flujo (leer offline, reconectar, guardar Progreso); solo Playwright.
- En la suite completa falló una vez `progress.spec.ts` (retoma el offset exacto) y pasó 3 de 3 en aislamiento. No se comprobó contra main si es flaky previo.

In the code: src/lib/progress-queue.ts (enqueueProgress, flushProgress, sessionRejected, purgeProgressQueue), src/components/preload.tsx (arranque, online, visibilitychange), src/components/reader.tsx (catch del PUT en `push`), src/components/account-settings.tsx (signOut), tests/progress-offline.spec.ts.
