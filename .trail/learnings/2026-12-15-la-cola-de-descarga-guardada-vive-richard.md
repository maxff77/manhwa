---
title: La cola de descarga guardada vive en su propia base y se purga al cerrar sesión y en un 401 con sesión vigente
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 6, tokens: 1514986 }
id: l-b52f3035
scope: repo
status: active
replaces: l-0d374dea
src: agent
touches:
  - src/components/account-settings.tsx
  - src/components/chapter-selection.tsx
  - src/components/preload.tsx
  - src/lib/download-queue.ts
  - src/lib/progress-queue.ts
  - tests/download-queue.spec.ts
---

## Decided
- La cola de descarga (#56) vive en una IndexedDB propia, separada de la de Descargas, para no tocar el esquema que otras pruebas siembran.
- Al abrir la app, la Precarga automática solo corre si la cola guardada está vacía; si no, la cola se retoma sola con un Toast.
- Un 5xx, 408 o 429 al pedir el manifiesto conserva la entrada; un 4xx la saca. Igual que la cola de Progreso.
- Cerrar sesión y un 401 con sesión local vigente purgan también esta cola, para que otra cuenta no la retome.

## Tried and ruled out
- Pruebas unitarias: el repo no tiene corredor unitario; todo es e2e de Playwright.

## Watch out
- indexedDB.open sobre una base que no existe la crea vacía y la app ya no puede guardar en ella: los helpers de test miran indexedDB.databases() antes.
- Las entradas no llevan id de Usuario, y una cola retomada no tiene Cancelar ni progreso. Si Preload se remonta con una descarga en curso podría repetir un Capítulo; no se probó.
- El 401 con sesión vigente no tiene test propio.

In the code: src/lib/download-queue.ts, src/lib/progress-queue.ts (sessionRejected), src/components/preload.tsx, src/components/account-settings.tsx (signOut), tests/download-queue.spec.ts.
