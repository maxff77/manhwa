---
title: "El service worker solo usa el shell del lector como respaldo cuando tiene lista de precache, para que el push se pueda activar en desarrollo"
author: Richard
date: 2026-12-27
branch: main
cost: { minutes: 9, tokens: 969673 }
id: l-ab038e24
scope: repo
status: active
replaces: l-c3f7221d
src: agent
touches:
  - tests/sw-sin-precache.spec.ts
  - src/app/sw.ts
---

## Decided
#83: en desarrollo la lista de precache llega vacía y pedir el shell del lector rompía el script, así que no había suscripción push. El respaldo de navegación se activa solo con lista. Probado el 27 dic en desarrollo con sesión iniciada: activar en Ajustes guarda la suscripción (204).

## Tried and ruled out
Permiso, clave VAPID y servicio push: los tres estaban bien donde falló.

## Watch out
- Un servidor de producción arrancado antes de reconstruir sigue fallando (worker redundant, precache con 500): reiniciarlo.
- Riesgo sin probar: al activar el push en desarrollo queda un worker instalado que puede servir Serie y Biblioteca viejas.

In the code:
- src/app/sw.ts: navigateFallback condicionado a precacheEntries.
- tests/sw-sin-precache.spec.ts compila el worker sin lista y lo registra.
