---
title: "Las hojas animadas se esperan en pantalla antes de pulsar, porque en la CI lenta el clic no llega"
author: Richard
date: 2026-12-27
branch: main
cost: { minutes: 64, tokens: 3511041 }
id: l-49376d09
scope: repo
status: active
src: agent
touches:
  - src/app/sw.ts
  - tests/sw-sin-precache.spec.ts
  - src/components/follow-button.tsx
  - tests/follow.spec.ts
  - "src/app/series/[slug]/page.tsx"
  - src/components/chapter-selection.tsx
  - src/components/downloads-section.tsx
  - src/components/preload.tsx
  - src/lib/download-queue.ts
  - src/lib/downloads.ts
---

## Decided
La prueba espera a que el botón de la hoja esté entero en pantalla antes de pulsarlo: la hoja entra animada desde abajo y en la CI, más lenta, el clic no llegaba y agotaba los 30 s.
Una sesión revocada se detecta al preguntar por la sesión en cada arranque o vuelta a la app: si el servidor responde que no hay sesión y la fecha local sigue vigente, se purga el dispositivo aunque no haya Progreso pendiente.

## Tried and ruled out
Repetir la prueba 20 veces en local pasa siempre, igual que retrasar el registro del service worker. Solo se reprodujo frenando la CPU 4 veces con CDP (Emulation.setCPUThrottlingRate): 5 de 5 en rojo antes, 10 de 10 en verde después.
Disparar la purga solo con el 401 al enviar el Progreso: con la cola vacía nunca llegaba y las Descargas de una cuenta revocada se quedaban.

## Watch out
Un fallo que solo sale en la CI con "element is not stable" se reproduce aquí frenando la CPU.

In the code: tests/install-invite.spec.ts.
Un fallo de red o del servidor no purga: solo una respuesta correcta que dice que no hay sesión.

In the code: rememberSession en src/lib/progress-queue.ts.
