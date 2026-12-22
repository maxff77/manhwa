---
title: "Las portadas de Colecciones y de la vista compartida ya salían propias desde #61; #62 solo añadió el test de contrato, y el test de retomar offset falla tambié…"
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 10, tokens: 1139766 }
id: l-61212578
scope: repo
status: active
src: agent
touches:
  - tests/collections.spec.ts
  - src/lib/collections.ts
  - src/lib/image-url.ts
  - tests/progress.spec.ts
  - "src/app/compartida/[shareId]/page.tsx"
---

## Decided
- #62 no necesitó cambios de código: #61 ya cambió el SQL de Colecciones (devuelve el slug) y el og:image absoluto de la Serie y de la vista compartida. Solo se añadió un test de contrato que mira el HTML de la Biblioteca, la vitrina, el editor y la vista compartida.
- Una Serie retirada o sin portada no rompe la Colección: llega como hueco o sin imagen, y el test lo comprueba.

## Tried and ruled out
- Culpar al proxy de portadas del fallo de `progress.spec.ts:566` (retomar la Página y el offset exacto): se reconstruyó el commit anterior a #61 y falla igual 2 de cada 3 veces. No lo causa el proxy; la causa real no se investigó.

## Watch out
- Tras comparar con un commit viejo, `.next` queda con ese build: correr `npm run build:test` antes de la siguiente suite.
- La revisión de código marcó tres riesgos fuera de este cambio: SSRF en el endpoint de suscripciones push, el límite de acceso que confía en `x-forwarded-for`, y la lectura de membresía fuera de la transacción al guardar una Colección.

In the code: tests/collections.spec.ts (test del #62), src/lib/collections.ts, src/lib/image-url.ts, tests/progress.spec.ts:566.
