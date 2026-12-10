---
title: "Olympus cambió el CDN de imágenes: el host viejo quedó con certificado autofirmado y la CSP bloqueaba el nuevo"
author: Richard
date: 2026-12-09
branch: design/theme-uber
cost: { minutes: 40, tokens: 7919134 }
id: l-46a7e7b0
scope: repo
status: active
src: agent
touches:
  - tests/account-settings-ui.spec.ts
  - playwright.config.ts
  - src/lib/push-client.ts
  - tests/account-ui.spec.ts
  - tests/auth-ui.spec.ts
  - tests/oauth-ui.spec.ts
  - tests/push-subscriptions.spec.ts
  - ".debug-probe/sample-old-paths.mjs"
  - next.config.ts
  - ".debug-probe/probe-lazy-and-reader.mjs"
---

## Decided
El «no cargan las imágenes desde la IP de la LAN» no era un problema de red ni del celular: pasaba igual en localhost. Dos causas independientes, medidas con Chromium:
- `media.imagesolymp.xyz` presenta un certificado autofirmado (`CN=olympus-origin`, grado T en SSL Labs, sin ancla de confianza en Mozilla ni Apple). Todo navegador lo rechaza con `net::ERR_CERT_AUTHORITY_INVALID`; con `curl -k` responde 0 bytes, así que el host está muerto, no solo mal configurado.
- La Fuente migró a `img.imolbl1.site` (Cloudflare, TLS válido) y ese host NO estaba en `img-src`: el navegador bloqueaba con motivo `csp`.
La API viva de Olympus ya devuelve portadas y Páginas solo desde el host nuevo. El host nuevo sirve los mismos paths que el viejo (medido: 25/25 portadas y 15/15 Páginas dan 200).
Fix: sumar el host nuevo a la CSP y correr el backfill del Catálogo para reescribir las portadas persistidas. Las Páginas del lector se arreglan solas: cada apertura re-sincroniza por posición.

## Tried and ruled out
- Sospechar de la IP LAN, del service worker o de `allowedDevOrigins`: el probe comparó localhost contra la IP y dio el mismo fallo; en dev no hay SW registrado.
- Confiar en el certificado autofirmado instalándolo: el host no sirve bytes ni con `-k`, no hay nada que rescatar.
- Reescribir las URLs viejas a mano en la base: innecesario, el backfill diario ya reescribe `coverSourceUrl` desde el summary vivo.
- Leer «56 imgs, 26 cargadas» como imágenes rotas: las otras 30 eran lazy fuera del carril horizontal. Barrer cada carril en pasos de 500 px las carga todas (56/56, cero `requestfailed`).

## Watch out
- Un cambio de CSP en `next.config.ts` NO llega al build de tests hasta reconstruir: los headers se hornean en `routes-manifest.json`. Sin `npm run build:test` el test nuevo pasa contra dev y falla contra `next start`.
- El probe de imágenes debe afirmar `naturalWidth > 0` Y mirar `requestfailed`: sin lo segundo, una imagen lazy fuera de viewport se confunde con una rota.
- Los carriles de la home tienen scroll horizontal: barrer solo vertical deja 30 portadas sin decodificar y parece un bug.
- El host viejo sigue en la CSP a propósito: quitarlo no aporta nada y las filas antiguas aún pueden existir en otra base.

In the code:
- `next.config.ts`: `imageOrigins` suma `https://img.imolbl1.site` junto a `https://media.imagesolymp.xyz`.
- Regresión: `tests/image-csp.spec.ts` lee la cabecera `content-security-policy` de `/` y afirma que `img-src` contiene el host vivo. Antes no había ningún test sobre la CSP.
- Refresco de portadas: `npm run catalog:backfill` (61 páginas, 901 Series, 0 fallos). Tras él, las 888 portadas apuntan al host nuevo.
- Verificado: typecheck limpio, `npm run build:test`, test nuevo 2 veces verde, suite completa 200 passed y 1 flaky (`progress.spec.ts:566`, verde al reintentarlo aislado).
- Sonda reproducible: Chromium contra `http://<ip-lan>:3001/`, barrer `.scroll-shadow` en pasos de 500 px y afirmar `loaded === total` con `requestfailed` vacío.
