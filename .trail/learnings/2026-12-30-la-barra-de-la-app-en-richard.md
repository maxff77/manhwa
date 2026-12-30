---
title: "La barra de la app en móvil: volver es la flecha y el tema con sesión está en Ajustes"
author: Richard
date: 2026-12-30
branch: worktree-agent-a308d3064e8fb61d6
cost: { minutes: 31, tokens: 1430285 }
id: l-8420d57e
scope: repo
status: active
replaces: l-dfe79daa
src: agent
touches:
  - src/components/site-header.tsx
  - src/app/globals.css
  - src/components/theme-toggle.tsx
---

## Decided
- #105: la fila no cabía en móvil. Por debajo de 640px `.nh-back-label` se oculta (el nombre lo da `aria-label`), por debajo de 360px también el rótulo de Biblioteca, y `SiteHeader` pinta `ThemeToggle` solo sin sesión; con sesión el tema es `ThemeChoice` en Ajustes.
- Sigue vigente de la barra: marca o volver al inicio, segmento al centro, cuenta al final; estilos en reglas `.nh-*` de `globals.css`; el segmento activo lleva filete de 1px del acento y `aria-current`.
- `ThemeChoice` usa `RadioGroup variant="secondary"` porque la primaria casi no se ve sin marcar sobre el fondo claro de la página.

## Tried and ruled out
- Detectar el solape con `scrollWidth`: no hay scroll horizontal aunque los controles se pisen. `tests/navbar.spec.ts` compara las cajas de los controles.

## Watch out
- Las reglas `.nh-*` van sin capa y ganan a las utilidades de Tailwind.
- Cambiar la altura de la cabecera rompe la animación ligada al scroll de `.edit-bar`, escrita en px.
- Un flujo de Reticle que pulse `theme-toggle` solo vale sin sesión.
