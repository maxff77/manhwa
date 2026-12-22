---
title: La cola de descarga persistente se prueba con 4 e2e de Playwright y se guarda en su propia base IndexedDB
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 12, tokens: 1797411 }
id: l-0d374dea
scope: repo
status: active
src: agent
touches:
  - tests/download-queue.spec.ts
  - src/lib/download-queue.ts
  - src/components/chapter-selection.tsx
  - src/components/preload.tsx
  - src/components/account-settings.tsx
  - src/lib/downloads.ts
  - src/lib/db.ts
  - src/lib/progress-queue.ts
  - docs/specs/offline-pwa.md
  - tests/series-download.spec.ts
---

## Decided
- El Usuario confirmó (#56) probar la cola de descarga persistente con 4 pruebas e2e de Playwright, una por criterio visible: recargar a mitad continúa la cola con aviso, la Precarga automática no corre con cola manual pendiente, Cancelar y los Capítulos terminados salen de la cola guardada, y cerrar sesión purga la cola.
- La cola vive en una base IndexedDB propia (manhwa-download-queue), separada de la de Descargas: así no se toca el esquema que ya siembran otras pruebas.
- La Precarga automática solo se lanza al abrir si la cola guardada está vacía; la cola pendiente se retoma sola con un Toast «Retomando la descarga».

## Tried and ruled out
- Pruebas unitarias de la cola: el repo no tiene corredor unitario, todo se prueba de punta a punta.
- Una quinta prueba de fallo de IndexedDB: el Usuario eligió las 4 sin ella.

## Watch out
- Abrir con indexedDB.open una base que aún no existe la crea vacía y la app ya no puede guardar en ella: los helpers de test miran indexedDB.databases() antes de abrir.
- El test de Cancelar depende de la ruta /lento/ del fixture de imágenes (1,5 s) y de esperas de tiempo: puede ser sensible.
- Cancelar no aborta el Capítulo en curso, solo lo que no ha empezado. Si falla la petición del manifiesto, no hay registro ni Error visible.
- Pendiente: verificación visual con Reticle y el paso por impeccable que pide el ticket.

In the code: src/lib/download-queue.ts (enqueueDownloads, dequeueDownloads, resumeDownloadQueue, purgeDownloadQueue), src/components/chapter-selection.tsx (run), src/components/preload.tsx, src/components/account-settings.tsx (signOut), tests/download-queue.spec.ts.
