---
title: Descargas guarda en el dispositivo la portada y el número del Progreso para «Continuar» sin conexión
author: Richard
date: 2026-12-31
branch: worktree-agent-afb8e62e716baee8a
cost: { minutes: 4, tokens: 146662 }
id: l-451a45a5
scope: repo
status: active
src: agent
touches:
  - src/lib/downloads.ts
  - "src/app/api/series/[slug]/progress/route.ts"
  - src/components/preload.tsx
---

## Decided
- #112: el número del Capítulo del Progreso viaja en la cabecera `Progress-Number` de GET /api/series/<slug>/progress y no en el cuerpo, porque tests/progress.spec.ts compara el cuerpo entero y Descargas necesita el número: ese Capítulo puede no estar descargado.
- Las portadas van en la caché `offline-covers`, aparte de `offline-pages`, porque las pruebas y la purga tratan las claves de `offline-pages` como Páginas.
- Al abrir la app y al volver la red se vacía la cola de Progreso antes de traer lo conocido (`sync` en preload.tsx), para que lo traído ya incluya lo pendiente.
