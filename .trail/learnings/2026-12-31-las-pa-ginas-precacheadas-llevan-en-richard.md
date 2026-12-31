---
title: Las páginas precacheadas llevan en su revisión la lista de chunks del build
author: Richard
date: 2026-12-31
branch: worktree-agent-af79c4581ee46a854
cost: { minutes: 26, tokens: 371076 }
id: l-8a997238
scope: repo
status: active
src: agent
touches:
  - "src/app/serwist/[path]/route.ts"
  - src/app/descargas/page.tsx
---

## Decided
- /descargas es estática y se precachea, porque tiene que abrir sin conexión aunque no se haya visitado (#108).
- La revisión de cada página precacheada sale de su TSX más la lista de assets del build, porque su HTML nombra esos chunks: con solo el TSX, un cambio en un componente dejaba la revisión igual y el SW seguiría sirviendo HTML viejo que apunta a chunks borrados (deducido del código, no reproducido).

## Tried and ruled out
- Sacar la revisión del HTML emitido: falla con ENOENT porque el route handler se evalúa antes de que Next prerenderice.

In the code: manifestTransforms y SHELLS en src/app/serwist/[path]/route.ts.
