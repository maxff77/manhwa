---
title: "Olympus cambió el CDN de imágenes: el host viejo quedó con certificado autofirmado y la CSP bloqueaba el nuevo"
author: Richard
date: 2026-12-09
branch: design/theme-uber
cost: { minutes: 2, tokens: 717104 }
id: l-fa5a4f85
scope: repo
status: active
replaces: l-46a7e7b0
src: agent
touches:
  - next.config.ts
---

## Decided
El «no cargan las imágenes desde la IP de la LAN» no era red ni celular: pasaba igual en localhost. Dos causas independientes, medidas con Chromium:
- `media.imagesolymp.xyz` presenta un certificado autofirmado (`CN=olympus-origin`, grado T en SSL Labs). El navegador lo rechaza con `net::ERR_CERT_AUTHORITY_INVALID` y con `curl -k` responde 0 bytes: el host está muerto.
- La Fuente migró a `img.imolbl1.site` (Cloudflare, TLS válido) y ese host NO estaba en `img-src`: bloqueo con motivo `csp`.
La API viva ya devuelve portadas y Páginas solo desde el host nuevo, que sirve los mismos paths que el viejo (25/25 portadas y 15/15 Páginas dan 200).
Fix: sumar el host nuevo a la CSP y correr el backfill del Catálogo para reescribir las portadas persistidas. Las Páginas se arreglan solas: cada apertura re-sincroniza por posición.

## Tried and ruled out
- Sospechar de la IP LAN, del service worker o de `allowedDevOrigins`: el mismo fallo en localhost; en dev no hay SW registrado.
- Instalar el certificado autofirmado: el host no sirve bytes ni con `-k`.
- Reescribir las URLs viejas a mano: el backfill ya reescribe `coverSourceUrl` desde el summary vivo.
- Leer «56 imgs, 26 cargadas» como rotas: las otras 30 eran lazy fuera del carril horizontal.

## Watch out
- Un cambio de CSP en `next.config.ts` NO llega al build de tests hasta reconstruir: los headers se hornean en `routes-manifest.json`. Sin `npm run build:test` el test pasa contra dev y falla contra `next start`.
- Una sonda de imágenes debe afirmar `naturalWidth > 0` Y mirar `requestfailed`: sin lo segundo, una lazy fuera de viewport parece rota.
- Los carriles de la home tienen scroll horizontal: barrer solo vertical deja 30 portadas sin decodificar.
- El host viejo sigue en la CSP a propósito: filas antiguas pueden existir en otra base.

In the code:
- `next.config.ts`: `imageOrigins` suma `https://img.imolbl1.site` junto a `https://media.imagesolymp.xyz`.
- Regresión: `tests/image-csp.spec.ts` lee `content-security-policy` de `/` y afirma que `img-src` contiene el host vivo. Antes no había ningún test sobre la CSP.
- Refresco de portadas: `npm run catalog:backfill` (61 páginas, 901 Series, 0 fallos); tras él las 888 portadas apuntan al host nuevo.
- Verificado: typecheck limpio, `npm run build:test`, test nuevo verde dos veces, suite completa 200 passed y 1 flaky (`progress.spec.ts:566`, verde aislado).
- Sonda desechable (borrada): Chromium contra `http://<ip-lan>:3001/`, barrer `.scroll-shadow` en pasos de 500 px y afirmar `loaded === total` con `requestfailed` vacío.
