---
title: El aviso de espacio antes de descargar avisa con el peor caso y nunca bloquea
author: Richard
date: 2026-12-15
branch: design/theme-uber
cost: { minutes: 11, tokens: 899756 }
id: l-b26dc374
scope: repo
status: active
src: agent
touches:
  - src/components/chapter-selection.tsx
  - docs/specs/offline-pwa.md
  - tests/series-download.spec.ts
  - docs/agents/issue-tracker.md
---

## Decided
- El usuario eligió el 2026-12-15 (#57) estimar el peso de la selección con el máximo conocido por Capítulo (7,8 MiB) y avisar cuando eso supera el espacio libre (cuota menos uso). El aviso nunca bloquea Descargar y, si el dispositivo no reporta espacio, no aparece.
- Se acordaron tres tests e2e antes de escribirlos: avisa si no cabe, nunca bloquea y sin dato no avisa. Se descartó, por no estar pedido en el ticket, un cuarto test de «si cabe, no avisa».

## Tried and ruled out
- Avisar solo con el mínimo (1,4 MiB por Capítulo): casi nunca da falsos avisos, pero puede no avisar y fallar después.
- Mostrar el rango «de 1,4 a 7,8 MiB» en el texto: más honesto con la incertidumbre, pero más texto en la barra; el usuario prefirió el aviso simple con el máximo.

## Watch out
- docs/specs/offline-pwa.md dice que navigator.storage.estimate().quota no es fiable en Chrome (devuelve uso + 10 GiB artificiales), así que en Chrome real el aviso casi nunca saltará; los tests lo simulan con addInitScript.
- Pendiente en #57: verificación visual con Reticle y el paso por impeccable que pide el ticket; el aviso tiene estilo mínimo.

In the code: src/components/chapter-selection.tsx (SelectionBar, MAX_CHAPTER_BYTES), tests/series-download.spec.ts (tres tests al final del archivo).
