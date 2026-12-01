---
title: El flujo Reticle de follow agrega un paso de navegación inicial con timeout ancho porque el dev server compila en la primera carga
author: Richard
date: 2026-12-01
branch: design/theme-uber
cost: { minutes: 202, tokens: 32820266 }
id: l-530da4cb
scope: repo
status: active
src: agent
touches:
  - "src/app/api/series/[slug]/follow/route.ts"
  - src/app/biblioteca/page.tsx
  - "src/app/series/[slug]/page.tsx"
  - src/components/follow-button.tsx
  - src/components/site-header.tsx
  - tests/follow.spec.ts
  - tests/support/db.ts
  - ".reticle/flows/manhwa-927de0d9/drive-a-signed-in-usuario-follows-a-serie-from-its-pag.json"
---

## Decided
El flujo guardado `drive-a-signed-in-usuario-follows-a-serie-from-its-pag` lleva ahora un paso 0 `reticle_navigate` con `timeoutMs: 120000` y expect sobre `seguir-serie` antes del primer clic. Sin él, el replay perdía la sesión al recargar `startPath` porque el dev server de Next tarda más de 5 s en compilar la página en la primera petición tras un cambio.

## Tried and ruled out
- Dejar el flujo sin paso de espera: el replay reportaba `unverifiable` con «no page was connected after 5051ms».
- Aumentar solo el timeout del primer `reticle_act`: el presupuesto de resolución del ancla es una constante aparte (`ANCHOR_SETTLE_BUDGET_MS`) y no se estira con `timeoutMs`.

## Watch out
- El mismo patrón aplica a cualquier flujo cuyo `startPath` apunte a una página que el dev server aún no ha compilado tras un cambio: agregar un `reticle_navigate` con expect y timeout ancho como paso 0.
- Los flujos del lector ya usan este patrón desde #43 (ver learning `2026-11-27-los-flujos-guardados-de-la-home-richard.md`).

In the code:
- .reticle/flows/manhwa-927de0d9/drive-a-signed-in-usuario-follows-a-serie-from-its-pag.json: paso 0 `reticle_navigate` con `timeoutMs: 120000`.
