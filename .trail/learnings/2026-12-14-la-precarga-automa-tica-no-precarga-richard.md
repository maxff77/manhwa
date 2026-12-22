---
title: "La Precarga automática no precarga sin tipo de red, evicta solo automáticas y avisa la cuota llena con un Toast"
author: Richard
date: 2026-12-14
branch: design/theme-uber
cost: { minutes: 27, tokens: 0 }
id: l-691794af
scope: repo
status: active
replaces: l-212b29bb
src: agent
touches:
  - src/app/api/preload/next/route.ts
  - src/app/providers.tsx
  - src/components/downloads-section.tsx
  - src/components/preload.tsx
  - src/components/reader.tsx
  - src/lib/downloads.ts
  - src/lib/push-client.ts
  - tests/preload.spec.ts
  - DESIGN.md
---

## Decided
- Sin `navigator.connection` no se precarga (el Usuario lo confirmó). Hoy solo Chrome en Android lo expone: en Safari/iOS y Firefox el ajuste existe pero no descarga nada.
- El ajuste, el tope (500 MB / 1 GB / 2 GB) y el interruptor viven en el dispositivo (localStorage), como las Descargas. El interruptor sigue visible si el ajuste está encendido aunque no queden Descargas; si no, la precarga seguía activa sin forma de apagarla.
- La evicción solo toca automáticas, la más antigua primero. El Capítulo recién precargado cuenta para el tope pero no se evicta a sí mismo; sin esa exclusión un Capítulo mayor que el tope se borraba al terminar de descargarse.
- Una automática en `error` o `desactualizado` se reintenta al abrir la app; una manual nunca.
- La cuota llena (`QuotaExceededError`) se avisa con un Toast de HeroUI con botón a Descargas, no con un aviso a mano: DESIGN.md pide componer con HeroUI y reserva las sombras flotantes para capas.

## Tried and ruled out
- Tests unitarios de la lógica de cuota: no hay corredor unitario; se prueba de punta a punta con un tope de 300 B fijado en localStorage.
- Relajar el criterio de Wi-Fi para cubrir iOS/Firefox: cambia el criterio del ticket y gasta datos móviles.

## Watch out
- Pendiente: verificación con Reticle (no conectó), precargar al terminar un Capítulo, Series seguidas sin Progreso, evicción previa a la descarga y tests negativos de red.
- El rechazo por cuota se probó simulando el error en `Cache.put`, no con cuota real.
- `push-client.ts` mezcla trabajo de alertas sin commitear: de #35 solo entró el `export` de `iosWithoutInstall`.

In the code: src/lib/downloads.ts (`preloadNext`, `evictAutomatic`, `onWifi`, `PRELOAD_CAPS`), src/components/downloads-section.tsx, src/components/reader.tsx (Toast de cuota), tests/preload.spec.ts.
