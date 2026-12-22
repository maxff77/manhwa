---
title: La Precarga automática solo se prueba con la app corriendo y no precarga si el navegador no dice el tipo de red
author: Richard
date: 2026-12-14
branch: design/theme-uber
cost: { minutes: 30, tokens: 0 }
id: l-212b29bb
scope: repo
status: active
src: agent
touches:
  - tests/preload.spec.ts
  - src/lib/downloads.ts
  - src/components/downloads-section.tsx
  - src/app/api/preload/next/route.ts
  - src/components/preload.tsx
  - src/app/providers.tsx
  - src/lib/push-client.ts
  - src/components/reader.tsx
  - docs/agents/issue-tracker.md
  - docs/specs/offline-pwa.md
---

## Decided
- Los tests de #35 son solo de navegador (Playwright contra el build, como las Descargas de #34). No se añadió un corredor unitario ni se probó la lógica de evicción por separado: se prueba por lo que el Usuario ve en Descargas.
- Sin `navigator.connection` no se precarga, tal como pide el ticket. Hoy solo Chrome en Android lo expone, así que en Safari/iOS y Firefox el ajuste existe pero nunca descarga nada. El Usuario lo confirmó explícitamente.
- El ajuste de Precarga y el tope viven en localStorage del dispositivo (`manhwa-preload`, `manhwa-preload-cap`), igual que las Descargas: estado local, no de la cuenta.

## Tried and ruled out
- Pruebas directas de las reglas de cuota (qué automáticas borrar, si cabe un Capítulo) dentro del navegador: descartadas por más archivos de prueba y por fijar nombres de funciones; la evicción se cubre de punta a punta con un tope pequeño (300 B).
- Relajar el criterio de Wi-Fi para dar cobertura en iOS/Firefox: no elegido, cambiaría el criterio de aceptación y gastaría datos móviles.

## Watch out
- Siguen pendientes de #35: selector de tope 500 MB / 1 GB / 2 GB en la interfaz, evicción que priorice no leídas, aplicar el tope antes de descargar, precargar también al terminar un Capítulo, y la verificación con Reticle (su servidor MCP no conectó en esta sesión).
- El rechazo por cuota se probó simulando `QuotaExceededError` en `Cache.put`, no con una cuota real.

In the code: src/lib/downloads.ts (`onWifi`, `preloadNext`, `evictAutomatic`, `getPreloadCap`), src/components/preload.tsx, src/app/api/preload/next/route.ts, tests/preload.spec.ts.
