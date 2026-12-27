---
title: "La app se ofrece como PWA sin APK, invitando en el móvil sin obligar"
author: Richard
date: 2026-12-26
branch: main
cost: { minutes: 15, tokens: 1487404 }
id: l-646e75d5
scope: repo
status: active
src: agent
---

## Decided
El usuario eligió el 2026-12-26: solo PWA; se invita a instalar y se puede seguir en el navegador; solo en móvil. La invitación sale al terminar un Capítulo (si se cierra, vuelve a la semana), al descargar (con «Descargar de todos modos») y desde Ajustes.
In the code: src/lib/install.ts, src/components/install-invite.tsx, public/manifest.webmanifest (screenshots).
## Tried and ruled out
APK: no sirve en iPhone y fuera de Play Store obliga a repartir el archivo a mano.
## Watch out
Instalar en Android exige HTTPS. No se ha probado en un teléfono real; las pruebas simulan el evento beforeinstallprompt.
In the code: tests/install-invite.spec.ts.
