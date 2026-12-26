---
title: "La tarjeta de Serie dice «Cómic» fijo porque Olympus no envía si es manhwa, manga o manhua"
author: Richard
date: 2026-12-26
branch: main
cost: { minutes: 8, tokens: 1237064 }
id: l-512249e3
scope: repo
status: active
src: agent
touches:
  - src/components/cover-card.tsx
  - src/app/page.tsx
  - src/app/biblioteca/page.tsx
  - DESIGN.md
  - src/sources/olympus.ts
  - src/ingest/catalog.ts
---

## Decided
El usuario pidió mostrar el tipo en la tarjeta y, al saber que Olympus no lo envía, decidió el 2026-12-25 poner «Cómic» en todas.
In the code: src/components/cover-card.tsx

## Tried and ruled out
Traer el tipo real de Olympus: el 2026-12-25 su lista y el detalle de una Serie solo daban type = comic o novel. La columna Series.type vale MANHWA por defecto y no es un dato real.

## Watch out
No mostrar Series.type en pantalla mientras no haya otra Fuente que lo rellene.
