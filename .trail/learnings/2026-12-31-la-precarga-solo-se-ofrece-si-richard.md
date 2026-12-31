---
title: La Precarga solo se ofrece si el navegador dice el tipo de red
author: Richard
date: 2026-12-31
branch: worktree-agent-aa45da8c081e27a8c
cost: { minutes: 30, tokens: 406220 }
id: l-7db43297
scope: repo
status: active
src: agent
touches:
  - "src/lib/downloads.ts#canDetectWifi"
  - src/components/downloads-section.tsx
  - tests/preload.spec.ts
---

## Decided
- `canDetectWifi` mira que exista `navigator.connection.type`, no solo `navigator.connection` (#113): Chrome de escritorio expone el objeto sin `type`, y ahí la Precarga nunca se ejecutaría.
- Un dispositivo con `type` distinto de wifi (datos móviles) sí ve el ajuste: es compatible aunque ahora no tenga Wi-Fi.

## Watch out
- Las pruebas del interruptor tienen que simular `navigator.connection` con `type`; el Chromium de Playwright no lo trae y el ajuste no aparece.
