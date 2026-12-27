---
title: "Activar el push falla en desarrollo porque el service worker no arranca, y en un servidor viejo porque el build cambió por debajo"
author: Richard
date: 2026-12-27
branch: main
cost: { minutes: 3, tokens: 611727 }
id: l-c3f7221d
scope: repo
status: active
src: agent
touches:
  - src/lib/push-client.ts
  - src/components/service-worker.tsx
  - src/app/sw.ts
---

## Decided
#83: antes de tocar el código de suscripción, mirar contra qué servidor se prueba. Medido el 27 dic:
- En desarrollo el registro del service worker falla al evaluar el script: la lista de precache llega vacía y el shell del lector no está en ella (non-precached-url).
- En un servidor de producción arrancado antes de reconstruir, el worker queda redundant: 35 de 60 archivos del precache responden 500.
- En un servidor de producción recién arrancado, registrar, activar y suscribir funciona en Chrome headless contra FCM.

## Tried and ruled out
Permiso, clave VAPID y servicio push: los tres estaban bien donde falló.

## Watch out
Sin probar: el alta en la base y el interruptor de la cuenta con sesión iniciada. El fallo en desarrollo sigue sin arreglar.

In the code:
- src/lib/push-client.ts registra /serwist/sw.js también en desarrollo; src/components/service-worker.tsx solo en producción.
- src/app/sw.ts: navigateFallback /~reader; en desarrollo el script servido trae precacheEntries: void 0.
