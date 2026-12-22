---
title: "El pulido visual del #37 se commiteó aparte de los archivos mezclados con trabajo de Alertas y Descargas"
author: Richard
date: 2026-12-14
branch: design/theme-uber
cost: { minutes: 104, tokens: 0 }
id: l-387a92ce
scope: repo
status: active
src: agent
touches:
  - DESIGN.md
  - src/app/globals.css
  - src/app/~offline/page.tsx
  - src/components/downloads-section.tsx
  - src/components/reader.tsx
  - tests/pwa-offline.spec.ts
  - src/components/follow-button.tsx
  - src/components/chapter-menu.tsx
  - PRODUCT.md
---

## Decided
El 2026-12-14 el usuario eligió commitear solo los archivos limpios del #37 y dejar sin commitear los dos que mezclan el #37 con trabajo de otros tickets (Alertas #33 y Descargas #34-#36).

In the code: commit f3d96c0 con DESIGN.md, globals.css, ~offline/page.tsx, downloads-section.tsx, reader.tsx y tests/pwa-offline.spec.ts. Pendientes en el árbol: src/components/follow-button.tsx y src/components/chapter-menu.tsx.

## Tried and ruled out
Commitear todo junto: mezclaría el #37 con #33 y #34-#36 en un solo commit. Commitear solo follow-button.tsx: importa pushMessage, que existe únicamente en el push-client.ts sin commitear, y rompería el build de HEAD.

## Watch out
DESIGN.md ya describe los toasts de error y el área táctil de 44 px de esos dos archivos, así que va por delante del código hasta que se commiteen con su propio trabajo. El #37 sigue abierto: faltan el veredicto de Reticle y la verificación en navegador a 360, 768 y 1280 px.
